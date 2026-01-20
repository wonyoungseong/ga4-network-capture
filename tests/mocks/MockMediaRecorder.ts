/**
 * Mock MediaRecorder for testing
 *
 * Since actual MediaRecorder requires user gestures and tab capture,
 * this mock simulates the MediaRecorder API for testing purposes.
 */

export interface MockMediaRecorderOptions {
  mimeType?: string;
  audioBitsPerSecond?: number;
  videoBitsPerSecond?: number;
}

export interface MockBlobEvent {
  data: Blob;
  timecode?: number;
}

export type RecordingState = 'inactive' | 'recording' | 'paused';

export class MockMediaRecorder {
  stream: MediaStream;
  mimeType: string;
  state: RecordingState = 'inactive';
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;

  // Event handlers
  ondataavailable: ((event: MockBlobEvent) => void) | null = null;
  onstart: (() => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((error: Error) => void) | null = null;
  onpause: (() => void) | null = null;
  onresume: (() => void) | null = null;

  private chunks: Blob[] = [];
  private timeslice: number | undefined;
  private intervalId: ReturnType<typeof setInterval> | null = null;

  constructor(stream: MediaStream, options: MockMediaRecorderOptions = {}) {
    this.stream = stream;
    this.mimeType = options.mimeType || 'video/webm';
    this.videoBitsPerSecond = options.videoBitsPerSecond || 2500000;
    this.audioBitsPerSecond = options.audioBitsPerSecond || 128000;
  }

  static isTypeSupported(mimeType: string): boolean {
    const supportedTypes = [
      'video/webm',
      'video/webm;codecs=vp8',
      'video/webm;codecs=vp9',
      'video/webm;codecs=h264',
      'audio/webm',
      'audio/webm;codecs=opus',
    ];
    return supportedTypes.some((type) => mimeType.startsWith(type.split(';')[0]));
  }

  start(timeslice?: number): void {
    if (this.state !== 'inactive') {
      throw new Error('InvalidStateError: The MediaRecorder is not in the inactive state');
    }

    this.state = 'recording';
    this.timeslice = timeslice;
    this.chunks = [];

    // Simulate periodic data events if timeslice is provided
    if (timeslice && timeslice > 0) {
      this.intervalId = setInterval(() => {
        this.emitDataAvailable();
      }, timeslice);
    }

    if (this.onstart) {
      this.onstart();
    }
  }

  stop(): void {
    if (this.state === 'inactive') {
      throw new Error('InvalidStateError: The MediaRecorder is in the inactive state');
    }

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    // Emit final data
    this.emitDataAvailable();

    this.state = 'inactive';

    if (this.onstop) {
      this.onstop();
    }
  }

  pause(): void {
    if (this.state !== 'recording') {
      throw new Error('InvalidStateError: The MediaRecorder is not recording');
    }

    this.state = 'paused';

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    if (this.onpause) {
      this.onpause();
    }
  }

  resume(): void {
    if (this.state !== 'paused') {
      throw new Error('InvalidStateError: The MediaRecorder is not paused');
    }

    this.state = 'recording';

    if (this.timeslice && this.timeslice > 0) {
      this.intervalId = setInterval(() => {
        this.emitDataAvailable();
      }, this.timeslice);
    }

    if (this.onresume) {
      this.onresume();
    }
  }

  requestData(): void {
    if (this.state === 'inactive') {
      throw new Error('InvalidStateError: The MediaRecorder is in the inactive state');
    }

    this.emitDataAvailable();
  }

  private emitDataAvailable(): void {
    // Create a mock video chunk
    const mockVideoData = this.createMockVideoChunk();
    const blob = new Blob([mockVideoData], { type: this.mimeType });

    this.chunks.push(blob);

    if (this.ondataavailable) {
      this.ondataavailable({
        data: blob,
        timecode: Date.now(),
      });
    }
  }

  private createMockVideoChunk(): ArrayBuffer {
    // Create a minimal WebM-like header for testing
    // This is not a valid WebM file, just enough structure for tests
    const header = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, // EBML header
      0x93, // Size
      0x42, 0x86, 0x81, 0x01, // EBMLVersion
      0x42, 0xf7, 0x81, 0x01, // EBMLReadVersion
      0x42, 0xf2, 0x81, 0x04, // EBMLMaxIDLength
      0x42, 0xf3, 0x81, 0x08, // EBMLMaxSizeLength
      0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d, // DocType: webm
    ]);

    return header.buffer;
  }

  /**
   * Get all recorded chunks as a single Blob
   */
  getRecordedBlob(): Blob {
    return new Blob(this.chunks, { type: this.mimeType });
  }
}

/**
 * Mock MediaStream for testing
 */
export class MockMediaStream {
  id: string;
  active: boolean = true;
  private tracks: MockMediaStreamTrack[] = [];

  constructor() {
    this.id = `mock-stream-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  addTrack(track: MockMediaStreamTrack): void {
    this.tracks.push(track);
  }

  getTracks(): MockMediaStreamTrack[] {
    return [...this.tracks];
  }

  getVideoTracks(): MockMediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === 'video');
  }

  getAudioTracks(): MockMediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === 'audio');
  }

  removeTrack(track: MockMediaStreamTrack): void {
    const index = this.tracks.indexOf(track);
    if (index > -1) {
      this.tracks.splice(index, 1);
    }
  }

  clone(): MockMediaStream {
    const cloned = new MockMediaStream();
    this.tracks.forEach((track) => cloned.addTrack(track.clone()));
    return cloned;
  }
}

/**
 * Mock MediaStreamTrack for testing
 */
export class MockMediaStreamTrack {
  id: string;
  kind: 'video' | 'audio';
  label: string;
  enabled: boolean = true;
  muted: boolean = false;
  readyState: 'live' | 'ended' = 'live';

  onended: (() => void) | null = null;
  onmute: (() => void) | null = null;
  onunmute: (() => void) | null = null;

  constructor(kind: 'video' | 'audio', label?: string) {
    this.id = `mock-track-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    this.kind = kind;
    this.label = label || `Mock ${kind} track`;
  }

  stop(): void {
    this.readyState = 'ended';
    if (this.onended) {
      this.onended();
    }
  }

  clone(): MockMediaStreamTrack {
    const cloned = new MockMediaStreamTrack(this.kind, this.label);
    cloned.enabled = this.enabled;
    return cloned;
  }

  getSettings(): MediaTrackSettings {
    if (this.kind === 'video') {
      return {
        width: 1920,
        height: 1080,
        frameRate: 30,
        aspectRatio: 16 / 9,
      };
    }
    return {
      sampleRate: 48000,
      channelCount: 2,
      echoCancellation: true,
      noiseSuppression: true,
    };
  }

  getConstraints(): MediaTrackConstraints {
    return {};
  }

  getCapabilities(): MediaTrackCapabilities {
    return {} as MediaTrackCapabilities;
  }

  applyConstraints(_constraints?: MediaTrackConstraints): Promise<void> {
    return Promise.resolve();
  }
}

/**
 * Create a mock MediaStream with video and audio tracks
 */
export function createMockMediaStream(options?: { video?: boolean; audio?: boolean }): MockMediaStream {
  const stream = new MockMediaStream();
  const { video = true, audio = true } = options || {};

  if (video) {
    stream.addTrack(new MockMediaStreamTrack('video', 'Mock Video Track'));
  }

  if (audio) {
    stream.addTrack(new MockMediaStreamTrack('audio', 'Mock Audio Track'));
  }

  return stream;
}

/**
 * Install mock MediaRecorder globally for testing
 */
export function installMockMediaRecorder(): void {
  (globalThis as unknown as { MediaRecorder: typeof MockMediaRecorder }).MediaRecorder = MockMediaRecorder;
}

/**
 * Create test recording data
 */
export interface TestRecordingOptions {
  duration?: number; // in seconds
  chunkInterval?: number; // in milliseconds
}

export async function createTestRecording(
  options: TestRecordingOptions = {}
): Promise<{ blob: Blob; duration: number }> {
  const { duration = 5, chunkInterval = 1000 } = options;

  const stream = createMockMediaStream();
  const recorder = new MockMediaRecorder(stream as unknown as MediaStream);

  const chunks: Blob[] = [];

  recorder.ondataavailable = (event) => {
    chunks.push(event.data);
  };

  return new Promise((resolve) => {
    recorder.start(chunkInterval);

    setTimeout(() => {
      recorder.stop();
      const blob = new Blob(chunks, { type: recorder.mimeType });
      resolve({ blob, duration });
    }, duration * 1000);
  });
}
