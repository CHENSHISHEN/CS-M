// 取本机文件的绝对路径。Electron 32 起 File.path 已移除,改用 webUtils.getPathForFile。
export const getNativeFilePath = file => require('electron').webUtils.getPathForFile(file);
