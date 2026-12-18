import { installJsdomWebStorage } from './web-storage-setup';

// SCRUM-420: vor jedem Test Web Storage auf die jsdom-Instanz legen (Node 26).
installJsdomWebStorage();
