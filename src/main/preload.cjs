// The pages get one function: send a message to the main process and wait for the reply.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kidsLock', {
  send: message => ipcRenderer.invoke('kids', message),
});
