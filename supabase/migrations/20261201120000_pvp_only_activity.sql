-- Attendance corrections must be recalculated from PvP events only.
-- Preserve leadership and guild-day corrections.
update app.activity_stat_adjustments
set
  visited_delta = 0,
  missed_delta = 0,
  unmarked_delta = 0;
