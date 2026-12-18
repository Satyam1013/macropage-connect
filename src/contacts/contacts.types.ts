export interface ContactFilters {
  search?: string;
  tags?: string[];
  isOptedOut?: boolean;
  page?: number;
  limit?: number;
}

// "customField:<name>" addresses contact.customFields[<name>] in campaign
// column and variable mappings.
export const CUSTOM_FIELD_PREFIX = "customField:";
