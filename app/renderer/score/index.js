// Sheet music joins the player here. The rest of Lento is plain scripts, which see these on window.
import { Sheet } from './view.js'; import { Edit } from './edit.js'; import { Import } from './import.js'; import { Export, toPdf } from './export.js';
Object.assign(window, { Sheet, Edit, Import, toPdf }); Sheet.editor = Edit; Sheet.init(); Edit.init(); Import.init(); Export.init();
