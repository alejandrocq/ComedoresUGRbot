const puppeteer = require('puppeteer')

const IMAGES_PATH = 'data/images-new/'
const PDF_PATH = 'data/menu-new.pdf'
const SECTION_NAME = 'comedores'

// "MIÉRCOLES 9 de Dic" -> "miércoles,9d" (bot.py matches files by "<weekday>,<day>")
const toFileDate = heading => {
  const match = heading.trim().match(/^(\S+)\s+(\d+)/)
  return match === null ? null : match[1].toLowerCase() + ',' + match[2] + 'd'
}

(async () => {
  let browser = null
  try {
    browser = await puppeteer.launch({
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu'
      ]
    })

    const page = await browser.newPage()
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 2 })

    await page.goto(process.env.COMEDORES_URL, { waitUntil: 'networkidle2' })
    await page.waitForSelector('.menus-comedores-ugr')

    // Keep only the main "Comedores" section (h2 followed by h3 + table per day),
    // dropping other dining halls such as "Comedor PTS"
    const headings = await page.evaluate(sectionName => {
      const container = document.querySelector('.menus-comedores-ugr')
      let inSection = false
      let lastHeading = null
      const result = []
      for (const el of Array.from(container.children)) {
        const tag = el.tagName
        if (tag === 'H2') {
          inSection = el.textContent.trim().toLowerCase() === sectionName
          if (!inSection) el.remove()
        } else if (!inSection) {
          el.remove()
        } else if (tag === 'H3') {
          lastHeading = el.textContent
        } else {
          // Site scripts wrap each table in a collapsed accordion panel; expand it
          const table = tag === 'TABLE' ? el : el.querySelector('table')
          if (table === null) continue
          el.hidden = false
          el.style.display = 'block'
          table.setAttribute('data-menu-idx', String(result.length))
          result.push(lastHeading)
        }
      }
      return result
    }, SECTION_NAME)

    console.log('INFO Rendering ' + headings.length + ' images')

    let rendered = 0
    for (let i = 0; i < headings.length; i++) {
      const fileDate = headings[i] === null ? null : toFileDate(headings[i])
      if (fileDate === null) {
        console.error('WARN Skipping table with unrecognized date heading: ' + headings[i])
        continue
      }

      const table = await page.$('table[data-menu-idx="' + i + '"]')
      const imagePath = IMAGES_PATH + fileDate + '.png'
      await table.screenshot({ path: imagePath })
      rendered++
      console.log('INFO Image ' + imagePath + ' rendered successfully')
    }

    if (rendered === 0) throw new Error('No menu tables found on ' + process.env.COMEDORES_URL)

    // Print only the page title and the menu section as the weekly PDF
    await page.evaluate(() => {
      const title = document.querySelector('h1.page-title')
      const menu = document.querySelector('.menus-comedores-ugr')
      document.body.replaceChildren(...[title, menu].filter(el => el !== null))
    })
    await page.pdf({ path: PDF_PATH, format: 'A4', printBackground: true, margin: { top: '1cm', bottom: '1cm', left: '1cm', right: '1cm' } })
    console.log('INFO PDF ' + PDF_PATH + ' rendered successfully')

    await browser.close()
    console.log('INFO Browser closed')
  } catch (e) {
    if (browser !== null) {
      await browser.close()
      console.error("ERROR Can't render menu images", e.stack)
    } else {
      console.error("ERROR Can't render menu images. Browser not initialized.", e.stack)
    }
    process.exitCode = 1
  }
})()
