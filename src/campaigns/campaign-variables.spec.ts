import { BadRequestException } from "@nestjs/common";
import axios from "axios";
import { Types } from "mongoose";
import {
  assertCampaignMappings,
  resolveBodyParams,
} from "./campaign-variables";
import { ContactsService } from "../contacts/contacts.service";
import { TemplateSchema } from "../schemas/template.schema";
import { model } from "mongoose";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

const contact = {
  name: "Saved Name",
  phone: "+919826342943",
  email: "a@b.com",
  company: "Acme",
  customFields: { vehicle_number: "OLD-1" },
};
const texts = (r: ReturnType<typeof resolveBodyParams>) =>
  r.parameters.map((p) => p.text);

describe("resolveBodyParams", () => {
  it("resolves every mapping type in {{n}} order", () => {
    const res = resolveBodyParams(
      {
        "{{2}}": "contactPhone",
        "{{1}}": "contactName",
        "{{3}}": "contactEmail",
        "{{4}}": "company",
        "{{5}}": "customField:vehicle_number",
        "{{6}}": "fixed:Hello: there",
      },
      contact,
    );
    expect(texts(res)).toEqual([
      "Saved Name",
      "+919826342943",
      "a@b.com",
      "Acme",
      "OLD-1",
      "Hello: there",
    ]);
    expect(res.missing).toEqual([]);
  });

  it("prefers the CSV row, and reports empty values", () => {
    const res = resolveBodyParams(
      {
        "{{1}}": "contactName",
        "{{2}}": "customField:vehicle_number",
        "{{3}}": "company",
        "{{4}}": "customField:unknown",
      },
      contact,
      { values: { name: "Row Name" }, customFields: { vehicle_number: "" } },
    );
    expect(texts(res)).toEqual(["Row Name", "", "Acme", ""]);
    expect(res.missing).toEqual([
      "{{2}} (customField:vehicle_number)",
      "{{4}} (customField:unknown)",
    ]);
  });
});

describe("assertCampaignMappings", () => {
  it("accepts the frontend's values and rejects unsafe ones", () => {
    expect(() =>
      assertCampaignMappings({
        variableMapping: { "{{1}}": "customField:vehicle_number" },
        csvColumnMapping: {
          phone: "phone",
          "customField:vehicle_number": "Vehicle Number",
        },
      }),
    ).not.toThrow();
    for (const dto of [
      { variableMapping: { "{{1}}": 5 } },
      { variableMapping: { name: "contactName" } },
      { csvColumnMapping: { "customField:a.b": "A" } },
    ]) {
      expect(() => assertCampaignMappings(dto)).toThrow(BadRequestException);
    }
  });
});

describe("CSV custom field columns", () => {
  const query = <T>(v: T) => {
    const q = {
      select: () => q,
      lean: () => q,
      exec: () => Promise.resolve(v),
    };
    return q;
  };
  const url = "https://b.blr1.digitaloceanspaces.com/a.csv";
  const mapping = {
    phone: "phone",
    "customField:vehicle_number": "Vehicle Number",
  };

  function setup() {
    mockedAxios.get.mockResolvedValue({
      data: Buffer.from("phone,Vehicle Number\n9826342943,CG13Q0108"),
    });
    const contactModel = {
      find: jest.fn(() =>
        query([{ _id: new Types.ObjectId(), phone: "+919826342943" }]),
      ),
      insertMany: jest.fn(),
      bulkWrite: jest.fn().mockResolvedValue({}),
    };
    const service = new ContactsService(
      contactModel as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { service, contactModel };
  }

  it("saves them on existing contacts and returns the row values", async () => {
    const t = setup();
    const res = await t.service.prepareCsvAudience("t", url, mapping);
    expect(t.contactModel.bulkWrite).toHaveBeenCalledWith(
      [
        {
          updateOne: {
            filter: { tenantId: "t", phone: "+919826342943" },
            update: { $set: { "customFields.vehicle_number": "CG13Q0108" } },
          },
        },
      ],
      { ordered: false },
    );
    expect(res.contacts[0].customFields).toEqual({
      vehicle_number: "CG13Q0108",
    });
  });

  it("rejects a mapped header the file doesn't have", async () => {
    const t = setup();
    await expect(
      t.service.prepareCsvAudience("t", url, {
        phone: "phone",
        "customField:vehicle_number": "vehicle_number",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("Template JSON", () => {
  it("always includes sampleVariables and variableTypes", () => {
    const Template = model("TemplateJsonSpec", TemplateSchema);
    const json = new Template({ name: "t", body: "b" }).toJSON();
    expect(json).toMatchObject({ sampleVariables: {}, variableTypes: {} });
  });
});
