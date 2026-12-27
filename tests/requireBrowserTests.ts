import type {FullConfig, FullResult, Reporter, Suite, TestCase} from '@playwright/test/reporter'

export default class RequireBrowserTests implements Reporter {
  private selected:TestCase[] = []

  onBegin(_config:FullConfig,suite:Suite) {
    this.selected = suite.allTests()
  }

  async onEnd({status}:FullResult) {
    if (status !== 'passed') return
    // --list collects cases without producing results. A real skip or fixme
    // emits a skipped result, including when every case in a file is skipped.
    const skipped = this.selected.filter(test => test.results.some(result => result.status === 'skipped'))
    if (!this.selected.length) console.error('No browser tests were selected for this run.')
    else if (skipped.length) {
      for (const test of skipped) console.error('Skipped browser test:',test.titlePath().filter(Boolean).join(' › '))
    } else return
    return {status:'failed' as const}
  }
}
