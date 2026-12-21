/** A text segment or an image, audio clip or file with its media type and bytes. */
export type InputPart =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image' | 'audio' | 'file'; readonly mediaType: string; readonly data: Uint8Array };

/** A user message supplied as plain text or an ordered sequence of text and media parts. */
export type AgentInput = string | { readonly content: readonly InputPart[] };

export interface MediaInput {
  parts: InputPart[];
  bytes: number;
}

type BlobPart = {
  readonly type: Exclude<InputPart['type'], 'text'>;
  readonly data: Blob;
  readonly mediaType?: string;
};
export type ClientInput = string | { readonly content: readonly (InputPart | BlobPart)[] };
export type UploadPart = Extract<InputPart, { type: 'text' }> | Required<BlobPart>;
export interface UploadMedia {
  parts: UploadPart[];
  bytes: number;
}
