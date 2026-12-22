import { BaseProviderAdapter } from './base.js';
import { ProviderError } from '../utils/http.js';

export class CatalogStubAdapter extends BaseProviderAdapter {
  async chat() {
    throw new ProviderError(
      this.definition.notes || `${this.name} is catalog-registered only and not active for chat inference.`,
      {
        code: 'ADAPTER_STUB',
        status: 501,
        providerId: this.id,
      }
    );
  }
}
