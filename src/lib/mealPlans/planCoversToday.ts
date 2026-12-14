// A plan covers today if today falls in [week_start_date, +7 days), compared
// as local calendar dates. Plans aren't always Monday-anchored (a week can
// start on any day the user picked), so this checks the range rather than
// computing "this Monday". Shared by Home's Meal Plan badge and Inventory's
// "Missing for this week" card so both mean the same plan.
export function planCoversToday(weekStartDate: string): boolean {
  const start = new Date(`${weekStartDate}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  const now = new Date();
  return now >= start && now < end;
}
