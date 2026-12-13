/** Error thrown for every invalid input the library detects. */
export class SweepError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SweepError';
  }
}
