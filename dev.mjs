import { createServer } from 'vite'
import './server/index.ts'

// Let tsx load the config directly so Node won't watch Vite's temporary bundle.
const client = await createServer({ root: 'client', configLoader: 'native' })
await client.listen()
client.printUrls()
