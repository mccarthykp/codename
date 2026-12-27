import { defineConfig } from 'vitest/config'

export default defineConfig({
  envDir: false,
  test: {
    include: ['tests/frontend/*.test.tsx'],
    environment: 'jsdom',
    environmentOptions: {jsdom: {url: 'https://workspace.test/'}},
    env: {
      VITE_WORKSPACE_MODELS: 'server',
      VITE_CONTACT_ENDPOINT: 'https://contact.test/inquiries',
    },
    setupFiles: ['tests/frontend/setup.ts'],
    maxWorkers: 2,
    allowOnly: false,
    reporters: ['default', {
      onTestRunEnd(files, _errors, reason) {
        if (reason !== 'passed') return
        if (!files.some(file => file.children.allTests('passed').next().value)) {
          throw new Error('The React suite did not execute any tests.')
        }
        for (const file of files) {
          // A local -t filter reports other tests in the file as skipped.
          if (file.project.vitest.config.testNamePattern) continue
          const skipped = file.children.allTests('skipped').next().value
          if (skipped) throw new Error('Skipped React test: ' + skipped.fullName)
        }
      },
    }],
  },
})
