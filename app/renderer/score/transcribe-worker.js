// Writing a performance down takes up to a second or two, so it happens off the page.
import { transcribe } from './transcribe.js';
self.onmessage = ({ data }) => { try { self.postMessage({ id: data.id, result: transcribe(data.input) }); } catch (e) { self.postMessage({ id: data.id, error: String((e && e.message) || e) }); } };
