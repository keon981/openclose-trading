/** A source that will not answer for now, or not with this key. `reason` is for the user. */
export class SourceRefusal extends Error {
  override name = 'SourceRefusal';

  constructor(readonly reason: string) {
    super(reason);
  }
}
