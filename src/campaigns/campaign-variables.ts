import { BadRequestException } from "@nestjs/common";
import { CUSTOM_FIELD_PREFIX } from "../contacts/contacts.types";

const FIXED_PREFIX = "fixed:";

// variableMapping value → the contact field it reads.
const CONTACT_FIELDS = {
  contactName: "name",
  contactPhone: "phone",
  contactEmail: "email",
  company: "company",
  contactCompany: "company",
  contactCity: "city",
  contactState: "state",
  contactCountry: "country",
  contactJobTitle: "jobTitle",
} as const;

type ContactField = (typeof CONTACT_FIELDS)[keyof typeof CONTACT_FIELDS];

export type VariableContact = Partial<Record<ContactField, string>> & {
  customFields?: Record<string, unknown>;
};

/** What the uploaded CSV row said for this recipient. */
export interface CsvRowValues {
  // Only the standard fields whose column exists in the file.
  values?: Record<string, string>;
  customFields?: Record<string, string>;
}

function own(source: object | undefined, key: string): unknown {
  return source && Object.hasOwn(source, key)
    ? (source as Record<string, unknown>)[key]
    : undefined;
}

function toText(value: unknown): string {
  return typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
    ? String(value)
    : "";
}

// The uploaded row wins over the saved contact, even when its cell is empty;
// the contact is used only for columns the file doesn't have.
function resolveVariable(
  mapping: string,
  contact: VariableContact,
  row: CsvRowValues | undefined,
): string {
  if (mapping.startsWith(FIXED_PREFIX)) {
    return mapping.slice(FIXED_PREFIX.length);
  }
  if (mapping.startsWith(CUSTOM_FIELD_PREFIX)) {
    const name = mapping.slice(CUSTOM_FIELD_PREFIX.length);
    return toText(
      own(row?.customFields, name) ?? own(contact.customFields, name),
    );
  }
  const field = own(CONTACT_FIELDS, mapping) as ContactField | undefined;
  // Anything else is literal text (older campaigns saved it unprefixed).
  if (!field) return mapping;
  return toText(own(row?.values, field) ?? contact[field]);
}

/**
 * Body parameters in {{n}} order. `missing` lists the variables that resolved
 * to nothing — Meta rejects empty parameters.
 */
export function resolveBodyParams(
  variableMapping: Record<string, unknown> | undefined,
  contact: VariableContact,
  row?: CsvRowValues,
): { parameters: { type: "text"; text: string }[]; missing: string[] } {
  const missing: string[] = [];
  const parameters = Object.entries(variableMapping ?? {})
    .map(([key, value]) => {
      const match = /^\{\{(\d+)\}\}$/.exec(key);
      return match ? { key, index: Number(match[1]), value } : null;
    })
    .filter((e) => e !== null)
    .sort((a, b) => a.index - b.index)
    .map(({ key, value }) => {
      const mapping = toText(value);
      // Meta also rejects newlines, tabs and 4+ consecutive spaces.
      const text = resolveVariable(mapping, contact, row)
        .replace(/[\r\n\t]+/g, " ")
        .replace(/ {4,}/g, "   ")
        .trim();
      if (!text) missing.push(`${key} (${mapping || "not mapped"})`);
      return { type: "text" as const, text };
    });
  return { parameters, missing };
}

function assertStringMap(
  value: unknown,
  field: string,
): asserts value is Record<string, string> {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.values(value).some((v) => typeof v !== "string")
  ) {
    throw new BadRequestException(`${field} must be an object of strings`);
  }
}

// The name becomes a path under contact.customFields.
function assertCustomFieldName(key: string): void {
  const name = key.slice(CUSTOM_FIELD_PREFIX.length);
  if (!name.trim() || name.includes(".") || name.startsWith("$")) {
    throw new BadRequestException(
      `Invalid custom field "${key}": the name can't be empty, contain "." or start with "$"`,
    );
  }
}

export function assertCampaignMappings(dto: {
  variableMapping?: unknown;
  csvColumnMapping?: unknown;
}): void {
  const { variableMapping, csvColumnMapping } = dto;

  if (variableMapping !== undefined && variableMapping !== null) {
    assertStringMap(variableMapping, "variableMapping");
    for (const [key, value] of Object.entries(variableMapping)) {
      if (!/^\{\{\d+\}\}$/.test(key)) {
        throw new BadRequestException(
          `variableMapping key "${key}" must look like "{{1}}"`,
        );
      }
      if (value.startsWith(CUSTOM_FIELD_PREFIX)) assertCustomFieldName(value);
    }
  }

  if (csvColumnMapping !== undefined && csvColumnMapping !== null) {
    assertStringMap(csvColumnMapping, "csvColumnMapping");
    for (const key of Object.keys(csvColumnMapping)) {
      if (key.startsWith(CUSTOM_FIELD_PREFIX)) assertCustomFieldName(key);
    }
  }
}
