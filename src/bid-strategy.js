// Bid strategies and the goals each one works with, shared by creating an ad squad and by switching its strategy.
// Which goals each bid strategy works with (Snap's "Bid Strategy to Optimization Goal mapping"; lead form submissions also take a target cost,
// as Snap's bid table lists). LOWEST_COST_WITH_MAX_BID has no restrictions.
export const BID_STRATEGY_GOALS = {
  AUTO_BID: ["APP_INSTALLS", "IMPRESSIONS", "STORY_OPENS", "SWIPES", "USES", "VIDEO_VIEWS", "VIDEO_VIEWS_15_SEC", "PIXEL_PURCHASE", "PIXEL_SIGNUP", "PIXEL_PAGE_VIEW", "PIXEL_ADD_TO_CART", "APP_PURCHASE", "APP_SIGNUP", "APP_ADD_TO_CART", "APP_REENGAGE_PURCHASE", "APP_REENGAGE_OPEN", "LANDING_PAGE_VIEW"],
  TARGET_COST: ["APP_INSTALLS", "SWIPES", "USES", "VIDEO_VIEWS_15_SEC", "PIXEL_PURCHASE", "PIXEL_SIGNUP", "PIXEL_PAGE_VIEW", "PIXEL_ADD_TO_CART", "APP_PURCHASE", "APP_SIGNUP", "APP_ADD_TO_CART", "APP_REENGAGE_PURCHASE", "APP_REENGAGE_OPEN", "STORY_OPENS", "LANDING_PAGE_VIEW", "LEAD_FORM_SUBMISSIONS"],
};
export function checkStrategyGoal(strategy, goal) {
  const allowed = BID_STRATEGY_GOALS[strategy];
  if (allowed && goal && !allowed.includes(goal)) throw new Error(`${strategy} does not work with the goal ${goal}. Snap allows it for: ${allowed.join(", ")}. Use LOWEST_COST_WITH_MAX_BID (a max bid) for this goal.`);
}
