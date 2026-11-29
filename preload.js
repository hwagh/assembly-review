const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('licenseApi',{
  status:()=>ipcRenderer.invoke('license:status'),
  activate:k=>ipcRenderer.invoke('license:activate',k),
  machineId:()=>ipcRenderer.invoke('license:machine')
});
