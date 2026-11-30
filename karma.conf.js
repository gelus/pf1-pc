// Karma configuration file, see link for more information
// https://karma-runner.github.io/1.0/config/configuration-file.html

module.exports = function (config) {
  config.set({
    basePath: '',
    frameworks: ['jasmine', '@angular-devkit/build-angular'],
    plugins: [
      require('karma-jasmine'),
      require('karma-chrome-launcher'),
      require('karma-jasmine-html-reporter'),
      require('karma-coverage'),
      require('@angular-devkit/build-angular/plugins/karma')
    ],
    client: {
      // the library entries to check, by id prefix ("feat/,class/druid"), from LIBRARY_ONLY: scripts/check-library.mjs.
      // none checks every entry
      args: process.env.LIBRARY_ONLY ? [process.env.LIBRARY_ONLY] : [],
      jasmine: {
        // you can add configuration options for Jasmine here
        // the possible options are listed at https://jasmine.github.io/api/edge/Configuration.html
        // for example, you can disable the random execution with `random: false`
        // or set a specific seed with `seed: 4321`
      },
    },
    jasmineHtmlReporter: {
      suppressAll: true // removes the duplicated traces
    },
    customLaunchers: {
      ChromeHeadlessNoSandbox: {
        base: 'ChromeHeadless',
        flags: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
      }
    },
    coverageReporter: {
      dir: require('path').join(__dirname, './coverage/pf1-character-app'),
      subdir: '.',
      reporters: [
        { type: 'html' },
        { type: 'text-summary' }
      ]
    },
    reporters: ['progress', 'kjhtml'],
    // the library's checks build every class and archetype at all 20 levels, long stretches of work a test at a time:
    // the browser answers the runner late then, it has not gone away
    pingTimeout: 120000,
    browserNoActivityTimeout: 600000,
    browserDisconnectTimeout: 120000,
    browsers: ['Chrome'],
    restartOnFileChange: true
  });
};
