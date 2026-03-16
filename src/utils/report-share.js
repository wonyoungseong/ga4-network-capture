/**
 * Report Share Module
 * Handles uploading QA reports to the sharing server
 */

const STORAGE_KEY = 'ga4_share_config';

const DEFAULT_CONFIG = {
  serverUrl: '',
  apiKey: '',
  maxVideoSizeMB: 150
};

/**
 * Load share config from chrome.storage.local
 */
export async function loadShareConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      resolve({ ...DEFAULT_CONFIG, ...(result[STORAGE_KEY] || {}) });
    });
  });
}

/**
 * Save share config to chrome.storage.local
 */
export async function saveShareConfig(config) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEY]: config }, resolve);
  });
}

/**
 * Upload a single QA report to the server
 * @param {Object} recording - Recording object from IndexedDB
 * @param {Function} onProgress - Progress callback (0-100)
 * @returns {Promise<{id: string, url: string}>}
 */
export async function uploadQAReport(recording, onProgress = () => {}) {
  return uploadMultipleRecordings([recording], onProgress);
}

/**
 * Upload multiple recordings as a single report
 * @param {Array} recordings - Array of recording objects from IndexedDB
 * @param {Function} onProgress - Progress callback (0-100)
 * @returns {Promise<{id: string, url: string}>}
 */
export async function uploadMultipleRecordings(recordings, onProgress = () => {}) {
  const config = await loadShareConfig();

  if (!config.serverUrl) {
    throw new Error('서버 URL이 설정되지 않았습니다. 설정에서 서버 URL을 입력해주세요.');
  }

  if (!recordings || recordings.length === 0) {
    throw new Error('업로드할 녹화가 없습니다.');
  }

  // Validate all recordings have video
  for (const rec of recordings) {
    if (!rec.videoBlob) {
      throw new Error('영상 데이터가 없는 녹화가 있습니다.');
    }
    const sizeMB = rec.videoBlob.size / (1024 * 1024);
    if (sizeMB > config.maxVideoSizeMB) {
      throw new Error(`영상 크기(${sizeMB.toFixed(1)}MB)가 최대 허용 크기(${config.maxVideoSizeMB}MB)를 초과합니다.`);
    }
  }

  const formData = new FormData();

  // Append all video files
  recordings.forEach((rec) => {
    formData.append('video', rec.videoBlob, 'recording.webm');
  });

  // Build metadata
  const metadata = {
    recordings: recordings.map((rec) => ({
      duration: rec.duration || 0,
      createdAt: rec.createdAt ? new Date(rec.createdAt).toISOString() : new Date().toISOString(),
      issue: rec.issue || null,
      capturedEvents: rec.capturedEvents || [],
      environment: rec.environment || {}
    }))
  };

  formData.append('metadata', JSON.stringify(metadata));

  // Use XMLHttpRequest for upload progress
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) {
        const percent = Math.round((e.loaded / e.total) * 100);
        onProgress(percent);
      }
    });

    xhr.addEventListener('load', () => {
      if (xhr.status === 201) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('서버 응답을 파싱할 수 없습니다.'));
        }
      } else if (xhr.status === 413) {
        reject(new Error('영상 파일이 너무 큽니다.'));
      } else if (xhr.status === 401) {
        reject(new Error('API 키가 올바르지 않습니다.'));
      } else {
        reject(new Error(`업로드 실패 (${xhr.status})`));
      }
    });

    xhr.addEventListener('error', () => {
      reject(new Error('네트워크 오류가 발생했습니다. 서버 연결을 확인해주세요.'));
    });

    xhr.addEventListener('abort', () => {
      reject(new Error('업로드가 취소되었습니다.'));
    });

    const uploadUrl = `${config.serverUrl.replace(/\/$/, '')}/api/reports`;
    xhr.open('POST', uploadUrl);

    if (config.apiKey) {
      xhr.setRequestHeader('X-API-Key', config.apiKey);
    }

    xhr.send(formData);
  });
}
