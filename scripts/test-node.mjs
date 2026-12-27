// node --test reports a whole empty file as a pass. Require a real test
// summary from inside the file and keep Node's normal failure diagnostics.
import { spec } from 'node:test/reporters'
import { Readable } from 'node:stream'

async function* checked(events) {
  let ran = false
  for await (const event of events) {
    if (event.type === 'test:summary') {
      const {file, counts} = event.data
      if (file && counts.passed) ran = true
      if (!file && (!ran || counts.skipped || counts.todo)) {
        process.exitCode = 1
        console.error('Expected at least one passing test and no skips or todos')
      }
    }
    yield event
  }
}

export default async function* report(events) {
  yield* Readable.from(checked(events)).compose(new spec())
}
