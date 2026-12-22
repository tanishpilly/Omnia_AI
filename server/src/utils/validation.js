export class ValidationError extends Error {
  constructor(message, details = null) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
    this.status = 400;
    this.details = details;
  }
}

export function requireNonEmptyString(value, fieldName, maxLength = 32000) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationError(`${fieldName} is required and must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${fieldName} exceeds maximum length of ${maxLength} characters.`);
  }
  return trimmed;
}

export function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new ValidationError('messages must be a non-empty array.');
  }
  const allowedRoles = new Set(['system', 'user', 'assistant']);
  return messages.map((msg, idx) => {
    if (!msg || typeof msg !== 'object') {
      throw new ValidationError(`messages[${idx}] must be an object.`);
    }
    if (!allowedRoles.has(msg.role)) {
      throw new ValidationError(`messages[${idx}].role must be one of system, user, assistant.`);
    }
    const content = requireNonEmptyString(msg.content, `messages[${idx}].content`, 40000);
    return { role: msg.role, content };
  });
}

export function validateWordLimit(rawValue, fallback = 100) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return fallback;
  const num = Number(rawValue);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    throw new ValidationError('wordLimit must be an integer between 25 and 500.');
  }
  if (num < 25 || num > 500) {
    throw new ValidationError('wordLimit must be between 25 and 500 words.');
  }
  return num;
}

export function validateTemperature(rawValue, fallback = 0.7) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return fallback;
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < 0 || num > 2) {
    throw new ValidationError('temperature must be a number between 0 and 2.');
  }
  return num;
}

export function validateMaxTokens(rawValue, fallback = 1024) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return fallback;
  const num = Number(rawValue);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 16 || num > 8192) {
    throw new ValidationError('maxTokens must be an integer between 16 and 8192.');
  }
  return num;
}

export function validateRoutingPreference(rawValue) {
  const allowed = new Set(['cheapest', 'fastest', 'best_quality', 'balanced']);
  const normalized = String(rawValue || 'balanced').toLowerCase().trim();
  if (!allowed.has(normalized)) {
    throw new ValidationError('preference must be one of: cheapest, fastest, best_quality, balanced.');
  }
  return normalized;
}
