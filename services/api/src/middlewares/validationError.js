export class ValidationError extends Error {
  constructor(details) {
    super('Invalid request');
    this.status = 400;
    this.code = 'VALIDATION_ERROR';
    this.details = details;
  }
}

export function validationDetails(source, issues) {
  // Zod issue messages and paths can contain values supplied by the client.
  return [...new Set(issues.map(({ code }) => code))].map((code) => ({ source, code }));
}
