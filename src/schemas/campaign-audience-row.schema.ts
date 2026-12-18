import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument } from "mongoose";

export type CampaignAudienceRowDocument = HydratedDocument<CampaignAudienceRow>;

// What the uploaded CSV said for one recipient. Kept per campaign because the
// upload URL expires before a later launch, and the saved contact may differ.
@Schema()
export class CampaignAudienceRow {
  @Prop({ required: true })
  campaignId!: string;

  @Prop({ required: true })
  contactId!: string;

  @Prop({ type: Object })
  values?: Record<string, string>;

  @Prop({ type: Object })
  customFields?: Record<string, string>;
}

export const CampaignAudienceRowSchema =
  SchemaFactory.createForClass(CampaignAudienceRow);
CampaignAudienceRowSchema.index({ campaignId: 1, contactId: 1 });
