export const EXPORT_APP_ID = 'kanbam';

export type SchemaErrorCode = 'INVALID_JSON' | 'INVALID_SCHEMA' | 'UNSUPPORTED_SCHEMA_VERSION';

export interface SchemaError {
  readonly code: SchemaErrorCode;
  readonly message: string;
}
