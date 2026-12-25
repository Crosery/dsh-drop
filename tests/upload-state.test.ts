/**
 * Regression tests for 0.3.0+ / 0.4.x composer attachment upload states:
 * eager image draft uploads (`uploadsPending`) and terminal Host-refused
 * failures (`reason` + `uploadFailureText`).
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hasPendingUploads, uploadFailureOutcome, type DraftUploadLike } from '../src/client/upload-state.ts'

describe('hasPendingUploads', () => {
  it('treats file drafts as pending until ready (0.1.3+)', () => {
    assert.equal(hasPendingUploads([{ id: 'f1', kind: 'file' }], undefined), true)
    assert.equal(hasPendingUploads([{ id: 'f1', kind: 'file' }], { f1: { status: 'uploading', loaded: 10, total: 100 } }), true)
    assert.equal(hasPendingUploads([{ id: 'f1', kind: 'file' }], { f1: { status: 'error', message: 'net' } }), true)
    assert.equal(hasPendingUploads([{ id: 'f1', kind: 'file' }], { f1: { status: 'ready' } }), false)
  })

  it('ignores image drafts without an upload entry (0.1.x–0.2.x and subagents)', () => {
    assert.equal(hasPendingUploads([{ id: 'i1', kind: 'image' }], undefined), false)
    assert.equal(hasPendingUploads([{ id: 'i1', kind: 'image' }], {}), false)
    assert.equal(hasPendingUploads([{ id: 'i1' }], {}), false)
  })

  it('tracks eager image draft uploads when present in uploads (0.3.0+ / 0.4.x)', () => {
    assert.equal(hasPendingUploads([{ id: 'i1', kind: 'image' }], { i1: { status: 'uploading', loaded: 1, total: 2 } }), true)
    assert.equal(hasPendingUploads([{ id: 'i1', kind: 'image' }], { i1: { status: 'error', message: 'too large', reason: 'size' } }), true)
    assert.equal(hasPendingUploads([{ id: 'i1', kind: 'image' }], { i1: { status: 'ready' } }), false)
  })
})

describe('uploadFailureOutcome', () => {
  it('keeps transient errors retryable with their error message', () => {
    const err: DraftUploadLike = { status: 'error', message: 'connection reset' }
    assert.deepEqual(uploadFailureOutcome(err), { retryable: true, failureText: 'connection reset' })
  })

  it('marks Host-refused errors with reason as non-retryable and prefers uploadFailureText', () => {
    const refused: DraftUploadLike = { status: 'error', message: 'raw error', reason: 'too_large' }
    assert.deepEqual(
      uploadFailureOutcome(refused, (reason) => `Refused: ${reason}`),
      { retryable: false, failureText: 'Refused: too_large' },
    )
    // Falls back to raw message when formatter is absent or returns empty string.
    assert.deepEqual(uploadFailureOutcome(refused), { retryable: false, failureText: 'raw error' })
    assert.deepEqual(uploadFailureOutcome(refused, () => ''), { retryable: false, failureText: 'raw error' })
  })

  it('returns no failure text for non-error states', () => {
    assert.deepEqual(uploadFailureOutcome(undefined), { retryable: true, failureText: undefined })
    assert.deepEqual(uploadFailureOutcome({ status: 'ready' }), { retryable: true, failureText: undefined })
    assert.deepEqual(uploadFailureOutcome({ status: 'uploading', loaded: 5 }), { retryable: true, failureText: undefined })
  })
})
