import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '../shared/types'

const CHECK_EVERY = 6 * 3_600_000

/**
 * Looks for new versions on the GitHub releases page. Nothing is downloaded
 * until the user agrees; after that it downloads, installs and restarts on
 * its own.
 */
export class Updater {
  status: UpdateStatus = { state: 'idle' }

  constructor(private onChange: (s: UpdateStatus) => void) {}

  private set(s: UpdateStatus) {
    this.status = s
    this.onChange(s)
  }

  start() {
    // Updates only apply to the installed app, not to a dev run.
    if (!app.isPackaged) return
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.on('update-available', (info) => {
      if (this.status.state === 'downloading' || this.status.state === 'installing') return
      this.set({ state: 'available', version: info.version })
    })
    autoUpdater.on('download-progress', (p) => {
      this.set({ ...this.status, state: 'downloading', percent: Math.round(p.percent) })
    })
    autoUpdater.on('update-downloaded', (info) => {
      this.set({ state: 'installing', version: info.version })
      // Silent install, then start the new version.
      setTimeout(() => autoUpdater.quitAndInstall(true, true), 1500)
    })
    autoUpdater.on('error', (e) => {
      // A failed background check isn't worth bothering anyone about; a failed download is.
      if (this.status.state === 'downloading') this.set({ ...this.status, state: 'error', message: e?.message ?? 'Update failed.' })
    })
    void this.check()
    setInterval(() => void this.check(), CHECK_EVERY)
  }

  private async check() {
    if (this.status.state === 'downloading' || this.status.state === 'installing') return
    try {
      await autoUpdater.checkForUpdates()
    } catch {
      // Offline or no release yet; try again at the next interval.
    }
  }

  async download() {
    if (this.status.state !== 'available' && this.status.state !== 'error') return
    this.set({ ...this.status, state: 'downloading', percent: 0, message: undefined })
    try {
      await autoUpdater.downloadUpdate()
    } catch (e) {
      this.set({ ...this.status, state: 'error', message: (e as Error)?.message ?? 'Update failed.' })
    }
  }

  dismiss() {
    if (this.status.state === 'available' || this.status.state === 'error') this.set({ ...this.status, state: 'dismissed' })
  }
}
