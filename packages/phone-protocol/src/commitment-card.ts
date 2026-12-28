/** What a person said they would do, noted as theirs (`OptionCardData.commitment`); its Undo takes it back. */
export interface CommitmentCardData {
  demand: string;
  what: string;
  /** Their own words. */
  quote: string;
  /** YYYY-MM-DD. */
  due?: string;
}

/** `OptionCardData.commitment`: set on the line that says it. */
export interface CommitmentCardField {
  commitment?: CommitmentCardData;
}
