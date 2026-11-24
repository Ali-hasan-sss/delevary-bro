import { I18nManager } from "react-native";
import { registerRootComponent } from "expo";
import App from "./App";

// Arabic-only app: force RTL layout, but keep left/right as physical sides
// so textAlign:"right" and sidebar right:0 stay on the right edge.
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);
I18nManager.swapLeftAndRightInRTL(false);

registerRootComponent(App);
