// The threads page of the fixtures, opened on a conversation: `?chat=<bot id>` is what this tab was left on, so a script
// about a conversation does not have to walk there from the Studio. A place the tab already has stays, across reloads too.
// Imported before the app, which reads the place as its modules load.
import { readPlace, rememberPlace } from "../../src/lib/studio/place";

const chat = new URLSearchParams(location.search).get("chat");
if (chat && !readPlace()) rememberPlace({ activeView: "chat", selectedId: chat });
