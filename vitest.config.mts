import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname) },
  },
  test: {
    environment: 'node',
    // components/**: lógica pura junto da tela (batch-logic, editor) também
    // precisa rodar na suíte, senão o teste existe mas nunca executa.
    include: ['tests/**/*.test.ts', 'components/**/*.test.ts'],
  },
})
