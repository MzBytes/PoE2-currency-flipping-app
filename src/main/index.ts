import { app, BrowserWindow, ipcMain, Notification, protocol, shell } from 'electron'
import { join } from 'node:path'
import { COMMUNITY_ART_HOST, ICON_HOST, type ItemId } from '../core'
import type { DeepPartial, Settings } from '../shared/types'
import { Controller } from './controller'
import { Store } from './db'
import { Http } from './http'
import { Updater } from './updater'

const APP_ID = 'io.github.mzbytes.poe2flipfinder'

protocol.registerSchemesAsPrivileged([
  { scheme: 'icon', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

let store: Store
let controller: Controller
let win: BrowserWindow | null = null
let iconHttp: Http
let updater: Updater

/** Serves currency icons from SQLite, downloading each one the first time it's needed. */
function registerIconProtocol() {
  protocol.handle('icon', async (req) => {
    const url = decodeURIComponent(new URL(req.url).pathname.slice(1))
    const allowed = url.startsWith(ICON_HOST + '/') || url.startsWith(COMMUNITY_ART_HOST + 'Art/')
    if (!allowed) return new Response(null, { status: 404 })
    const hit = store.icon(url)
    if (hit) return new Response(Buffer.from(hit.data), { headers: { 'Content-Type': hit.contentType } })
    try {
      const res = await iconHttp.get(url)
      const data = new Uint8Array(await res.arrayBuffer())
      const type = res.headers.get('content-type') ?? 'image/png'
      store.saveIcon(url, type, data)
      return new Response(data, { headers: { 'Content-Type': type } })
    } catch {
      return new Response(null, { status: 502 })
    }
  })
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#121214',
    autoHideMenuBar: true,
    title: 'PoE2 Flip Finder',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  win.on('closed', () => (win = null))
}

function registerIpc() {
  ipcMain.handle('view:get', () => controller.view())
  ipcMain.handle('league:set', (_e, league: string) => controller.setLeague(String(league)))
  ipcMain.handle('holding:set', (_e, item: ItemId, amount: number | null) =>
    controller.setHolding(String(item), amount === null ? null : Number(amount)),
  )
  ipcMain.handle('gold:set', (_e, amount: number) => controller.setGold(Number(amount)))
  ipcMain.handle('settings:update', (_e, patch: DeepPartial<Settings>) => controller.saveSettings(patch))
  ipcMain.handle('refresh', () => controller.refresh())
  ipcMain.handle('goldFee:add', (_e, item: ItemId, amount: number, gold: number) =>
    controller.recordGoldFee(String(item), Number(amount), Number(gold)),
  )
  ipcMain.handle('goldFee:clear', () => controller.clearGoldFees())
  ipcMain.handle('update:install', () => updater.download())
  ipcMain.handle('update:dismiss', () => updater.dismiss())
  ipcMain.handle('history:get', (_e, a: ItemId, b: ItemId) => controller.pairHistory(String(a), String(b)))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(async () => {
    app.setAppUserModelId(APP_ID)
    store = new Store(join(app.getPath('userData'), 'flipfinder.sqlite'))
    controller = new Controller(store, app.getVersion(), (title, body) => {
      if (Notification.isSupported()) new Notification({ title, body }).show()
    })
    controller.onView((view) => win?.webContents.send('view:changed', view))
    // Icons are static CDN files, so they get their own queue with a short gap
    // instead of waiting behind exchange API requests.
    iconHttp = new Http(controller.userAgent, () => 100)
    registerIconProtocol()
    registerIpc()
    updater = new Updater((status) => controller.setUpdate(status))
    createWindow()
    updater.start()
    await controller.start()
  })

  app.on('window-all-closed', () => {
    controller?.stop()
    store?.close()
    app.quit()
  })
}
