/**
 * Static metadata for broker onboarding checklist (GET /broker/profile-field-schema).
 * `sectionKey` matches `incompleteSections` entries from profile-completion.
 */
export type BrokerProfileFieldKind =
  | 'boolean'
  | 'string'
  | 'number'
  | 'string[]'
  | 'reference[]'
  | 'date';

export interface BrokerProfileFieldDefinition {
  sectionKey: string;
  key: string;
  label: string;
  description?: string;
  kind: BrokerProfileFieldKind;
  /** Bank block is optional and never counted toward completion */
  requiredForCompletion: boolean;
}

export const BROKER_PROFILE_FIELD_SCHEMA: BrokerProfileFieldDefinition[] = [
  {
    sectionKey: 'kyc',
    key: 'kycCompleted',
    label: 'KYC',
    description: 'Mark when KYC is complete',
    kind: 'boolean',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'cityTagging',
    key: 'taggedCities',
    label: 'City tagging',
    description: 'Cities you operate or tag for coverage',
    kind: 'string[]',
    requiredForCompletion: true,
  },
  {
    sectionKey: 'commoditySpecialization',
    key: 'commoditySpecializations',
    label: 'Commodity specialization',
    kind: 'string[]',
    requiredForCompletion: true,
  },
  {
    sectionKey: 'yearsInMarket',
    key: 'yearsInMarket',
    label: 'Years in market',
    kind: 'number',
    requiredForCompletion: true,
  },
  {
    sectionKey: 'businessDetailsGst',
    key: 'businessDetailsSummary',
    label: 'Business details',
    description:
      'Summary of business details. GST: provide gstNumber, declare not applicable, or complete GST on your main user profile.',
    kind: 'string',
    requiredForCompletion: true,
  },
  {
    sectionKey: 'businessDetailsGst',
    key: 'gstNumber',
    label: 'GST number (if applicable)',
    kind: 'string',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'businessDetailsGst',
    key: 'noGstDeclaration',
    label: 'GST not applicable',
    kind: 'boolean',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'references',
    key: 'references',
    label: 'References',
    kind: 'reference[]',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'bankDetails',
    key: 'bankName',
    label: 'Bank name (optional)',
    kind: 'string',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'bankDetails',
    key: 'bankAccountNumber',
    label: 'Bank account number (optional)',
    kind: 'string',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'bankDetails',
    key: 'bankIfsc',
    label: 'Bank IFSC (optional)',
    kind: 'string',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'reputationChecks',
    key: 'reputationCheckCompleted',
    label: 'Reputation checks',
    kind: 'boolean',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'languagesHandled',
    key: 'languagesHandled',
    label: 'Languages handled',
    kind: 'string[]',
    requiredForCompletion: true,
  },
  {
    sectionKey: 'disputeHistoryReview',
    key: 'disputeHistoryReviewAcknowledged',
    label: 'Dispute history review',
    kind: 'boolean',
    requiredForCompletion: false,
  },
  {
    sectionKey: 'brokerOnboardingAgreement',
    key: 'brokerOnboardingAgreementAcceptedAt',
    label: 'Broker onboarding agreement',
    kind: 'date',
    requiredForCompletion: true,
  },
];
