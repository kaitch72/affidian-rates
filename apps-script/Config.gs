/**
 * Affidian rates feed: SETTINGS
 *
 * Which rows from the Affidian rates page go in which category.
 * This is the file you'll edit most. (It replaces scraper/categories.json.)
 *
 * After editing: click Save, pick "testRun" in the function menu at the
 * top, click Run, and read the Execution log. If it says "All checks
 * passed", pick "updateRates" and Run it to publish the change.
 *
 * How each category works:
 * Each category matches one tile and one URL hash (index.html#savings).
 * 'sources' pick rows from the tables on the Affidian rates page. 'section'
 * matches the heading above a table, 'include' matches the first column of a
 * row, 'exclude' removes rows. All matching ignores upper/lower case.
 * 'title' replaces the row name and moves the original text to a smaller
 * second line (handy for balance tiers). 'rate_header' picks which column
 * holds the rate. 'detail_columns' adds other columns (like a term) to the
 * second line. 'extra_rows' add rows typed in by hand, for products the page
 * links out for instead of listing a rate; 'position': 'start' puts the row
 * at the top instead of the bottom; 'only_if_missing' skips the hand-typed
 * row if the page ever lists that product with a real rate. 'rate_note' puts
 * small gray text above each rate in that category (like "as low as");
 * delete the line to remove it.
 *
 * Patterns are regular expressions. Inside the quotes a backslash must be
 * typed twice: a word edge (\b) is written as "\\b".
 */

var CONFIG = {
  "source_url": "https://www.affidiancu.org/resources/tools/rates",
  "max_rate_percent": 30,
  "categories": {
    "savings": {
      "title": "Savings Accounts",
      "rate_label": "APY",
      "rate_header": "APY",
      "note": "Minimum balance $100 to pay dividends.",
      "required": true,
      "sources": [
        {
          "section": "other accounts",
          "include": "savings|christmas|holiday|club|ira",
          "exclude": "money market|certificate|checking"
        }
      ]
    },
    "checking": {
      "title": "Checking Accounts",
      "rate_label": "APY",
      "rate_header": "APY",
      "required": true,
      "sources": [
        {
          "section": "high-yield checking$|high yield checking$",
          "include": ".",
          "title": "High-Yield Checking"
        },
        {
          "section": "tier ii|tier 2",
          "include": ".",
          "title": "High-Yield Checking Tier II"
        },
        {
          "section": "other accounts",
          "include": "checking",
          "exclude": "high.yield"
        }
      ]
    },
    "money-market": {
      "title": "Money Markets",
      "rate_label": "APY",
      "rate_header": "APY",
      "required": true,
      "sources": [
        {
          "section": "other accounts",
          "include": "money market"
        }
      ]
    },
    "certificates": {
      "title": "Certificates / CDs",
      "rate_label": "APY",
      "rate_header": "APY",
      "required": true,
      "sources": [
        {
          "section": "other accounts",
          "include": "certificate|month|\\bcd\\b|year",
          "exclude": "money market|savings|checking"
        }
      ]
    },
    "credit-cards": {
      "rate_note": "as low as",
      "title": "Credit Cards",
      "rate_label": "APR",
      "rate_header": "APR",
      "required": true,
      "sources": [
        {
          "section": "loans",
          "include": "visa|card"
        }
      ]
    },
    "personal-loans": {
      "rate_note": "as low as",
      "title": "Personal Loans",
      "rate_label": "APR",
      "rate_header": "APR",
      "detail_columns": "term",
      "required": true,
      "sources": [
        {
          "section": "loans",
          "include": "signature|personal|share secured|certificate secured|line of credit|student",
          "exclude": "visa|card|home equity|heloc"
        }
      ],
      "extra_rows": [
        {
          "name": "Student Loans",
          "rate": "Ask us",
          "only_if_missing": "student loan"
        }
      ]
    },
    "home-loans": {
      "rate_note": "as low as",
      "title": "Home Loans",
      "rate_label": "APR",
      "rate_header": "APR",
      "detail_columns": "term",
      "required": true,
      "sources": [
        {
          "section": "loans",
          "include": "heloc|home equity|mortgage",
          "exclude": "visa|card"
        }
      ],
      "extra_rows": [
        {
          "name": "1st Mortgages Loans",
          "rate": "Ask us",
          "only_if_missing": "1st mortgage",
          "position": "start"
        }
      ]
    },
    "vehicle-loans": {
      "rate_note": "as low as",
      "title": "Vehicle Loans",
      "rate_label": "APR",
      "rate_header": "APR",
      "detail_columns": "term",
      "required": true,
      "sources": [
        {
          "section": "loans",
          "include": "auto|vehicle|\\bcars?\\b|truck|motorcycle|\\brv\\b|boat|recreational",
          "exclude": "visa|card|credit"
        }
      ]
    }
  }
};
