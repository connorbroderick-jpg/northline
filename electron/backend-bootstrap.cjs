const { pathToFileURL } = require('node:url')

const serverEntry = process.argv[2]

if (!serverEntry) {
  console.error('Northline backend bootstrap did not receive a server entry path.')
  process.exit(1)
}

import(pathToFileURL(serverEntry).toString()).catch((error) => {
  const message = error instanceof Error ? error.message : 'unknown error'

  console.error(`Northline backend failed to load: ${message}`)
  process.exit(1)
})
