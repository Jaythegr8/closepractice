module.exports = {
  name: 'kbhome',
  domains: ['kbhome.com', 'www.kbhome.com'],
  scrape: async (page, url) => {
    console.log(`Starting KB Home scrape for URL: ${url}`);
    
    // Set a realistic User-Agent to avoid getting blocked
    await page.setExtraHTTPHeaders({
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9'
    });

    // Navigate to the URL
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    
    // Wait for the body or main content to load
    await page.waitForSelector('body', { timeout: 10000 });
    
    // Give dynamic JS a small window to execute and render floor plans
    await page.waitForTimeout(3000);

    // 1. Extract raw data
    const title = await page.title();
    const rawText = await page.evaluate(() => document.body.innerText);

    // 2. Base selector-based extraction as primary/fallback
    const selectorResult = await page.evaluate(() => {
      const getMeta = (name) => {
        const el = document.querySelector(`meta[property="${name}"]`) || document.querySelector(`meta[name="${name}"]`);
        return el ? el.getAttribute('content') : '';
      };

      // Extract Name
      let name = '';
      const h1El = document.querySelector('h1');
      if (h1El) name = h1El.innerText.trim();
      if (!name) name = getMeta('og:title') || getMeta('twitter:title');
      if (!name) name = document.title;
      if (name) {
        name = name
          .replace(/\s*\|\s*KB Home.*/i, '')
          .replace(/New Homes\s+(for Sale\s+)?in\s+/i, '')
          .replace(/New Homes\s+(for Sale\s+)?-\s+/i, '')
          .trim();
      }

      // Extract Location
      let location = '';
      const addressEl = document.querySelector('.kb-community-header__address, .community-address, .address, [class*="address"], [class*="location"]');
      if (addressEl) location = addressEl.innerText.trim();
      if (!location) {
        // Try searching for city/state pattern in heading elements
        const headings = Array.from(document.querySelectorAll('h2, h3, p, span'));
        for (const el of headings) {
          const text = el.innerText.trim();
          if (text.match(/^[A-Za-z\s.]+,\s*[A-Z]{2}\s*\d*$/)) {
            location = text;
            break;
          }
        }
      }

      // Extract Price Range
      let price_range = '';
      const priceEl = document.querySelector('.kb-community-header__price, .price, .community-price, [class*="price"]');
      if (priceEl) price_range = priceEl.innerText.trim();
      if (!price_range) {
        const textElements = Array.from(document.querySelectorAll('span, p, div, h3'));
        for (const el of textElements) {
          const text = el.innerText.trim();
          if (text.match(/^(From\s+the|From|Low|Mid|High|pricing\s+from)\s+\$?[0-9,kK]+/i)) {
            price_range = text;
            break;
          }
        }
      }

      // Extract Floor Plans (basic selector approach)
      const floor_plans = [];
      const planCards = Array.from(document.querySelectorAll('.kb-floorplan-card, .floorplan-card, .plan-card, [class*="floorplan"], [class*="plan-card"]'));
      for (const card of planCards) {
        const text = card.innerText;
        const nameMatch = card.querySelector('h3, h4, .plan-name, [class*="name"]');
        const priceMatch = card.querySelector('.plan-price, .price, [class*="price"]');
        const bedsMatch = text.match(/(\d+)\s*beds?/i);
        const bathsMatch = text.match(/(\d+(\.\d+)?)\s*baths?/i);
        const sqftMatch = text.match(/(\d{3,4}(,\d{3})?)\s*sq\.?\s*ft\.?/i);

        if (nameMatch || sqftMatch) {
          floor_plans.push({
            name: nameMatch ? nameMatch.innerText.trim() : `Plan ${sqftMatch ? sqftMatch[1] : ''}`,
            beds: bedsMatch ? parseInt(bedsMatch[1], 10) : null,
            baths: bathsMatch ? parseFloat(bathsMatch[1]) : null,
            sqft: sqftMatch ? parseInt(sqftMatch[1].replace(/,/g, ''), 10) : null,
            price: priceMatch ? parseInt(priceMatch.innerText.replace(/[^0-9]/g, ''), 10) : null
          });
        }
      }

      // Extract Incentives
      let incentives = '';
      const incentiveEl = document.querySelector('.incentives, .offers, .promotions, [class*="incentive"], [class*="offer"], [class*="promotion"]');
      if (incentiveEl) incentives = incentiveEl.innerText.trim();

      // Extract Talking Points
      let talking_points = '';
      const descEl = document.querySelector('.community-description, .description, .about, [class*="description"], [class*="about"]');
      if (descEl) talking_points = descEl.innerText.trim();

      return {
        name,
        location,
        price_range,
        floor_plans,
        incentives,
        talking_points
      };
    });

    // 3. Robust LLM parsing layer to guarantee precision and handle frequent site updates
    let finalResult = { ...selectorResult };
    let confidence = {
      name: finalResult.name ? 'medium' : 'missing',
      location: finalResult.location ? 'medium' : 'missing',
      price_range: finalResult.price_range ? 'medium' : 'missing',
      floor_plans: finalResult.floor_plans && finalResult.floor_plans.length > 0 ? 'medium' : 'missing',
      incentives: finalResult.incentives ? 'medium' : 'missing',
      talking_points: finalResult.talking_points ? 'medium' : 'missing'
    };

    if (process.env.OPENAI_API_KEY) {
      try {
        console.log('Using OpenAI to extract structured data from raw community page text...');
        const textToAnalyze = rawText.substring(0, 15000);
        
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              {
                role: 'system',
                content: `You are a real estate web scraper assistant.
Extract the community details from the provided text.
Format your output ONLY as a JSON object matching this structure:
{
  "name": "Community Name (e.g. Teravalis)",
  "location": "City, State (e.g. Buckeye, AZ)",
  "price_range": "Price Range (e.g. Low $300s – Mid $400s)",
  "floor_plans": [
    { "name": "Plan Name (e.g. Desert Bloom)", "beds": 3, "baths": 2, "sqft": 1450, "price": 329000 }
  ],
  "incentives": "A detailed summary of active builder incentives, mortgage interest rate buydowns, or design credits (e.g. $10k closing cost credit)",
  "talking_points": "A summary of highlights and general features of the community"
}`
              },
              {
                role: 'user',
                content: `TITLE: ${title}\n\nCONTENT:\n${textToAnalyze}`
              }
            ],
            response_format: { type: "json_object" },
            temperature: 0.1
          })
        });

        if (response.ok) {
          const data = await response.json();
          const aiResult = JSON.parse(data.choices[0].message.content);
          
          if (aiResult.name) {
            finalResult.name = aiResult.name;
            confidence.name = 'high';
          }
          if (aiResult.location) {
            finalResult.location = aiResult.location;
            confidence.location = 'high';
          }
          if (aiResult.price_range) {
            finalResult.price_range = aiResult.price_range;
            confidence.price_range = 'high';
          }
          if (aiResult.floor_plans && aiResult.floor_plans.length > 0) {
            finalResult.floor_plans = aiResult.floor_plans;
            confidence.floor_plans = 'high';
          }
          if (aiResult.incentives) {
            finalResult.incentives = aiResult.incentives;
            confidence.incentives = 'high';
          }
          if (aiResult.talking_points) {
            finalResult.talking_points = aiResult.talking_points;
            confidence.talking_points = 'high';
          }
        } else {
          console.error(`OpenAI API request failed: ${response.status} ${response.statusText}`);
        }
      } catch (err) {
        console.error('Failed to run OpenAI extraction layer:', err);
      }
    }

    // Default values if missing
    if (!finalResult.name) finalResult.name = title || 'Unknown KB Home Community';
    if (!finalResult.location) finalResult.location = 'Unknown Location';
    if (!finalResult.price_range) finalResult.price_range = 'Price not available';
    if (!finalResult.floor_plans) finalResult.floor_plans = [];
    if (!finalResult.incentives) finalResult.incentives = 'None listed';
    if (!finalResult.talking_points) finalResult.talking_points = 'No description available';

    return {
      ...finalResult,
      confidence,
      raw_data: {
        title,
        text_length: rawText.length,
        excerpt: rawText.substring(0, 1000)
      }
    };
  }
};
