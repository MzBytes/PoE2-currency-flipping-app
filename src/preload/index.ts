import { contextBridge, ipcRenderer } from 'electron'
import type { Api, AppView } from '../shared/types'

const api: Api = {
  getView: () => ipcRenderer.invoke('view:get'),
  onView: (cb) => {
    const listener = (_e: unknown, view: AppView) => cb(view)
    ipcRenderer.on('view:changed', listener)
    return () => ipcRenderer.removeListener('view:changed', listener)
  },
  setLeague: (league) => ipcRenderer.invoke('league:set', league),
  setHolding: (item, amount) => ipcRenderer.invoke('holding:set', item, amount),
  setGold: (amount) => ipcRenderer.invoke('gold:set', amount),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  refresh: () => ipcRenderer.invoke('refresh'),
  recordGoldFee: (item, amount, gold) => ipcRenderer.invoke('goldFee:add', item, amount, gold),
  clearGoldFees: () => ipcRenderer.invoke('goldFee:clear'),
  pairHistory: (a, b) => ipcRenderer.invoke('history:get', a, b),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  dismissUpdate: () => ipcRenderer.invoke('update:dismiss'),
}

contextBridge.exposeInMainWorld('api', api)
