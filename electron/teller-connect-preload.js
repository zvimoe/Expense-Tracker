// Bridge for the Teller Connect window: hands the enrollment back to the main
// process. Exposes nothing else — this window loads Teller's remote script.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tellerBridge', {
  settings: ()           => ipcRenderer.invoke('tellerConnect:settings'),
  success:  (enrollment) => ipcRenderer.send('tellerConnect:success', enrollment),
  exit:     ()           => ipcRenderer.send('tellerConnect:exit'),
});
