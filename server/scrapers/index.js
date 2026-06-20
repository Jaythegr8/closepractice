const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const scrapers = [];

// Auto-discover scrapers in this directory
const files = fs.readdirSync(__dirname);
for (const file of files) {
  if (file === 'index.js' || !file.endsWith('.js')) continue;
  try {
    const scraper = require(path.join(__dirname, file));
    if (scraper.name && scraper.domains && typeof scraper.scrape === 'function') {
      scrapers.push(scraper);
      console.log(`Loaded scraper: ${scraper.name} for domains: ${scraper.domains.join(', ')}`);
    }
  } catch (err) {
    console.error(`Failed to load scraper from file ${file}:`, err);
  }
}

/**
 * Finds the correct scraper based on domain name
 * @param {string} urlString 
 * @returns {object|null} scraper module
 */
function findScraperForUrl(urlString) {
  try {
    const parsedUrl = new URL(urlString);
    const hostname = parsedUrl.hostname.toLowerCase();
    
    for (const scraper of scrapers) {
      if (scraper.domains.some(domain => domain === hostname || hostname.endsWith('.' + domain))) {
        return scraper;
      }
    }
  } catch (err) {
    console.error(`Invalid URL provided to finder: ${urlString}`, err);
  }
  return null;
}

/**
 * Scrape a community URL using the appropriate builder scraper
 * @param {string} url 
 * @returns {Promise<object>} scraped standard output
 */
async function scrape(url) {
  const scraper = findScraperForUrl(url);
  if (!scraper) {
    throw new Error(`No compatible scraper found for URL domain: ${url}`);
  }

  console.log(`Launching Playwright to scrape with ${scraper.name}...`);
  
  // Set custom browser download cache path environment so it matches where we installed it
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 }
    });
    const page = await context.newPage();
    
    // Execute the builder-specific scraper
    const result = await scraper.scrape(page, url);
    return result;
  } finally {
    await browser.close();
    console.log('Playwright browser closed');
  }
}

module.exports = {
  scrape,
  findScraperForUrl,
  scrapers
};
