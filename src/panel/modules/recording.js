/**
 * Recording Module (Facade)
 * Re-exports from recording-capture, recording-list, and recording-qa sub-modules.
 */

import { initCapture, captureEventDuringRecording, getRecordingState } from './recording-capture.js';
import { initList, updateRecordingListCount, renderRecordingList, closeRecordingListModal, getSelectedRecordings } from './recording-list.js';
import { initQA, openQAReport, editRecording, exportRecordingZip } from './recording-qa.js';

/**
 * Initialize all recording sub-modules
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references
 * @param {Function} deps.getRequests - Getter for requests array
 * @param {Function} deps.getCurrentSchema - Getter for current schema
 */
export async function initRecording(deps) {
  const elements = deps.elements || {};

  // Initialize list module first (provides updateRecordingListCount for capture)
  initList({
    elements,
    editRecording,
    exportRecordingZip
  });

  // Initialize QA module (provides openQAReport for capture)
  initQA({
    elements,
    renderRecordingList,
    updateRecordingListCount,
    closeRecordingListModal,
    getSelectedRecordings
  });

  // Initialize capture module last (depends on list + QA callbacks)
  await initCapture({
    elements,
    getRequests: deps.getRequests,
    getCurrentSchema: deps.getCurrentSchema,
    showQAReportModal: openQAReport,
    updateRecordingListCount
  });

  // Update count after all modules initialized
  await updateRecordingListCount();
}

export { captureEventDuringRecording } from './recording-capture.js';
export { updateRecordingListCount } from './recording-list.js';
