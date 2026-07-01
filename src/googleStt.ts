import { EventEmitter } from 'node:events'
import { SpeechClient, protos } from '@google-cloud/speech'

const client = new SpeechClient()

// Google closes a streamingRecognize call after ~5 minutes regardless of
// activity. For a long-running conversation, restart() is called proactively
// before that limit so audio in flight is never silently dropped.
const MAX_STREAM_MS = 4 * 60 * 1000 + 30 * 1000

export declare interface GoogleSttSession {
  on(event: 'final', listener: (text: string) => void): this
  on(event: 'interim', listener: (text: string) => void): this
  on(event: 'error', listener: (err: Error) => void): this
}

export class GoogleSttSession extends EventEmitter {
  private stream: ReturnType<SpeechClient['streamingRecognize']> | null = null
  private restartTimer: NodeJS.Timeout | null = null
  private stopped = false

  start() {
    this.stopped = false
    this.openStream()
  }

  private openStream() {
    this.stream = client
      .streamingRecognize({
        config: {
          encoding: 'LINEAR16',
          sampleRateHertz: 16000,
          languageCode: 'ja-JP',
          enableAutomaticPunctuation: true,
        },
        interimResults: true,
      })
      .on('error', err => {
        this.stream = null
        if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null }
        this.emit('error', err as Error)
        if (!this.stopped) setTimeout(() => this.openStream(), 2000)
      })
      .on('data', (data: protos.google.cloud.speech.v1.StreamingRecognizeResponse) => {
        const result = data.results?.[0]
        const transcript = result?.alternatives?.[0]?.transcript ?? ''
        if (!transcript) return
        if (result?.isFinal) {
          this.emit('final', transcript)
        } else {
          this.emit('interim', transcript)
        }
      })

    this.restartTimer = setTimeout(() => {
      if (this.stopped) return
      this.stream?.end()
      this.openStream()
    }, MAX_STREAM_MS)
  }

  sendPcm(chunk: Buffer) {
    if (this.stream?.writable) this.stream.write(chunk)
  }

  stop() {
    this.stopped = true
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.stream?.end()
    this.stream = null
  }
}
