const fs = require('fs');
const path = require('path');

const whatsapp = require('./whatsapp');
const gmail = require('./gmail');
const telegram = require('./telegram');
const discord = require('./discord');
const slack = require('./slack');
const github = require('./github');
const spotify = require('./spotify');

const RECIPES = {
  [whatsapp.id]: whatsapp,
  [gmail.id]: gmail,
  [telegram.id]: telegram,
  [discord.id]: discord,
  [slack.id]: slack,
  [github.id]: github,
  [spotify.id]: spotify,
};

function getRecipe(presetId) {
  if (!presetId) return null;
  return RECIPES[presetId] || null;
}

function hasRecipeBadge(presetId) {
  return Boolean(getRecipe(presetId)?.getBadgeCode);
}

function getDarkModeCss(presetId) {
  const recipe = getRecipe(presetId);
  if (!recipe) return '';
  if (typeof recipe.darkModeCss === 'string' && recipe.darkModeCss.trim()) {
    return recipe.darkModeCss;
  }
  const cssPath = path.join(__dirname, `${presetId}.darkmode.css`);
  try {
    if (fs.existsSync(cssPath)) return fs.readFileSync(cssPath, 'utf8');
  } catch {
    /* ignore */
  }
  return '';
}

/** Public recipe meta for renderer (which presets have DOM badges). */
function listRecipeMeta() {
  return Object.keys(RECIPES).map((id) => ({
    id,
    hasBadge: Boolean(RECIPES[id].getBadgeCode),
  }));
}

module.exports = {
  RECIPES,
  getRecipe,
  hasRecipeBadge,
  getDarkModeCss,
  listRecipeMeta,
};
