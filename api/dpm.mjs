import { makeHandler } from '../server/http.mjs';
import { productionStore } from '../server/store.mjs';
export default makeHandler({store:productionStore});
