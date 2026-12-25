/**
 * Upload lifecycle decisions for composer seat drafts across harness trains.
 *
 * - 0.1.3–0.2.x: generic `file` drafts upload on add (`uploads[id]`), while
 *   `image` drafts encode on send and have no entry in `uploads`.
 * - 0.3.0+: ordinary-session `image` drafts also upload on add and populate
 *   `uploads[id]`, while subagent continuation image drafts still have no
 *   entry; Host-refused uploads carry an error `reason` and cannot succeed on
 *   retry, with `uploadFailureText(reason)` supplying localized copy.
 *
 * Kept DOM-free so tests can pin every train's contract directly.
 * @module @crosery/dsh-drop/client/upload-state
 */

/** Minimal draft shape needed for upload-state decisions. */
export interface UploadDraftLike {
  readonly id: string
  readonly kind?: string | undefined
}

/** One draft's upload lifecycle, as the attachment seat reports it. */
export type DraftUploadLike =
  | { readonly status: 'uploading', readonly loaded: number, readonly total?: number | undefined }
  | { readonly status: 'ready' }
  | { readonly status: 'error', readonly message: string, readonly reason?: string | undefined }

/**
 * Whether any draft attachment is still waiting on a Host upload (uploading,
 * failed, or a `file` draft without a `ready` receipt).
 * @param attachments - current composer drafts.
 * @param uploads - per-draft upload states from the seat, when published.
 * @returns true when at least one draft has an unfinished upload.
 */
export function hasPendingUploads(
  attachments: readonly UploadDraftLike[],
  uploads: Readonly<Record<string, DraftUploadLike>> | undefined,
): boolean {
  return attachments.some((attachment) => {
    const upload = uploads?.[attachment.id]
    if (attachment.kind === 'file') return upload?.status !== 'ready'
    return upload !== undefined && upload.status !== 'ready'
  })
}

/**
 * Resolve display copy and retryability for one draft upload.
 *
 * A failed upload carrying a Host refusal `reason` (0.3.0+) is terminal and
 * never retryable; its localized copy comes from `uploadFailureText(reason)`
 * when supplied, falling back to `upload.message`.
 * @param upload - the draft's current upload state, if any.
 * @param uploadFailureText - optional seat formatter for refusal reasons.
 * @returns whether retry is allowed and any failure tooltip text.
 */
export function uploadFailureOutcome(
  upload: DraftUploadLike | undefined,
  uploadFailureText?: ((reason: string) => string) | undefined,
): { readonly retryable: boolean, readonly failureText: string | undefined } {
  if (upload?.status !== 'error') return { retryable: true, failureText: undefined }
  if (upload.reason !== undefined) {
    const localized = uploadFailureText?.(upload.reason)
    return {
      retryable: false,
      failureText: localized !== undefined && localized !== '' ? localized : upload.message,
    }
  }
  return { retryable: true, failureText: upload.message }
}
