/** Safe public error: never include a provider URL, credential, SQL or response. */
export class StorageUnavailableError extends Error {
  constructor() {
    super('Account storage is temporarily unavailable. Please try again.');
    this.name = 'StorageUnavailableError';
    this.status = 503;
    this.code = 'STORAGE_UNAVAILABLE';
  }
}
