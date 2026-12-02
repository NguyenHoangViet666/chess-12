import { createAppServer } from './app.js'

async function main() {
  const server = await createAppServer()
  const url = await server.listen(
    Number(process.env.PORT ?? 3001),
    process.env.HOST ?? '0.0.0.0',
  )
  console.log(`12x12 Tactical Chess server listening at ${url}`)

  const shutdown = async () => {
    await server.close()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
}

void main()
