import { registerRootComponent } from 'expo';

import App from './App';
// Background sync, started by the phone's watcher without opening the app.
import './src/background';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
