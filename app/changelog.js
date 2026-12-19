/* What's new, shown on the Changes tab, newest first. Player-facing only: the full development history is in
   docs/DEVLOG.md, and the versioning rules and the draft for the next release are in docs/RELEASING.md.
   2.0.0 is the one entry that lists everything new since 1.0. Later entries describe that release only, at a high
   level, grouped as new / improved / fixed. APP.VERSION is the top entry's version. */
(function (g) {
  const APP = g.APP = g.APP || {};
  APP.CHANGELOG = [
    {
      version: '2.7.1',
      date: '2026-12-18',
      items: {
        new: [],
        improved: [
          { text: 'Combined "Normal W100" and "Corrupted W500" into a single goal, "Max Rewards".', guide: 'goal', link: 'How the goals work' },
          'Gems set to Minimum was reworked to line up with the updated goal settings.',
          'Snowflakes on Automatic was rebalanced for the updated goal settings: the forecast compares both ways to spend them and keeps the better one for your goal.',
          'Reward times on the forecast were reworked to match the updated goal settings.',
          'Forecasts are fine-tuned for later waves. Goal times can move later, and some upgrades may change places in Upgrade Priority.',
          'The forecast warns you when a reward would be cutting it close.',
          { text: 'Min/Max Wave Reach shows two bars: where a single run can end, and your best wave in 24 hours of play. The 48h and 72h figures are in Wave Reach details.', guide: 'reach', link: 'How to read the bars' },
          'Check in now lets you update pet levels if a pet isn\'t purchased or at max level yet.',
          'Check in skips anything you\'ve already maxed.',
          'Updated the guide, with new topics for your stats, Undo, appearance and moving your build.'
        ],
        fixed: [
          'Fixed an issue where certain build combinations caused the gems required to max all gem upgrades to be incorrect.',
          'Spending gems now suggests Auto Gem Bar Refining earlier, based on your configured gem setting.',
          'Fixed the priority weight of the gem upgrade Unlock a Boon when all boons were already maxed.',
          'Mobile devices: resolved an issue where going back during Check in could change the button to Done.',
          'Undo now brings your build back after loading the example save or a planner code during setup.'
        ]
      }
    },
    {
      version: '2.7.0',
      date: '2026-12-16',
      items: {
        new: [
          { text: 'Min/Max Wave Reach now shows the best wave you can expect from a full day of play. Pick 24h, 48h or 72h in Settings → Appearance.', guide: 'reach', link: 'How to read the bar' },
          'New Best % on the Stats tab: your chance of beating your best wave in the next 12 and 24 hours of play.',
          { text: 'Gift timer: tap "A gift just appeared" on the Gifts card (Stats tab) and the planner estimates when your next one comes.', guide: 'gifts', link: 'How the timer works' },
          { text: 'A bar under the tabs tells you if your plan is up to date, and warns you once it\'s 15 hours old.', guide: 'priority', link: 'When plans update' },
          'If Wave 100 or 500 looks out of reach before the event ends, the planner asks if you want to go for your highest wave instead.',
          'Rewards, Settings, Feedback and Help are open before you set up your build, and you can send feedback without one.'
        ],
        improved: [
          { text: 'Fights are refined further with more builds and player data sent to the developer. Your waves, forecast and upgrade order can change. To compare, you can switch back to the old fights in Settings → Playstyle → Planning.', guide: 'fightRules', link: 'About the setting' },
          'Forecasts no longer expect you to be offered the best boon every time, so dates are more realistic.',
          'Less waiting: your plan is only worked out again when something changed, and your lists stay on screen meanwhile.',
          'Upgrade Priority shows what each later level gives, and income upgrades that can\'t pay off before your goal no longer come first.'
        ],
        fixed: [
          'Gifts come every 2 hours in corrupted runs too, as in game version 2.2.64.',
          'Unlock a Boon now has the right price in corrupted runs, where ranks 1 to 5 cost more.',
          'Coin, ore and bar income estimates are more accurate.',
          'Gems set to Minimum for goal now also counts the gem upgrades that open after you corrupt.',
          'Goals only a few hours away no longer show as about 13 hours.',
          'Blizzard can now be added in normal runs.',
          'Undo after loading a planner code or corrupting also brings back your settings and goal.',
          'The Stuck? box takes commas on iPhone.'
        ]
      }
    },
    {
      version: '2.6.0',
      date: '2026-12-13',
      items: {
        new: [
          { text: 'Stuck? card on the Stats and Plan tabs: enter where your last few runs ended to see whether a bad streak is just bad luck. Your build code includes those runs.', guide: 'stuck', link: 'How the check works' },
          'Average live run time on Min/Max Wave Reach.',
          { text: 'Wave Reach details (Settings, Appearance): the spread of your runs and your odds of reaching the next reward.', guide: 'reachDetail', link: 'What the figures mean' }
        ],
        improved: [
          'Min/Max Wave Reach shows a narrower, clearer range. Tap or slide along the bar to see how often runs end there.',
          'Refinery, Training and Snowflakes cards on the Stats tab share one cleaner layout.',
          'Rewards tab totals moved to their own Totals tab, laid out world by world for both runs.',
          'Once nothing better is left to buy with a resource, Upgrade Priority recommends its remaining upgrades.',
          'Tidier Rewards and Stats layouts on desktop, simpler training controls, and the Plan tab now says when every reward is earned.'
        ],
        fixed: [
          'The page no longer jumps when you raise upgrade ranks quickly or open a pop-up.',
          'Gifts now follow a fixed timer from the event start (every 2 hours, faster when corrupted) instead of restarting when you claim one.'
        ]
      }
    },
    {
      version: '2.5.0',
      date: '2026-12-12',
      items: {
        new: [
          'Fight rules setting (Settings, Planning): switch back to the old fight rules if the new ones look off for your build.'
        ],
        improved: [
          'Rebalanced fights to line up more closely with real gameplay, with the assistance of full recorded runs and build submissions. Wave Reach, the forecast and Upgrade Priority are still estimates, but should sit closer to your actual runs.'
        ],
        fixed: [
          'Slightly adjusted bar crafting times to better align with the in-game values.',
          'Snowy Warehouse and Enchanted Coal now show their in-game icons.'
        ]
      }
    },
    {
      version: '2.4.2',
      date: '2026-12-11',
      items: {
        new: [],
        improved: [
          { text: 'Changed the Play time setting into presets. Custom values on existing builds are unchanged and keep your values using the Custom preset.', guide: 'day', link: 'See the presets in the guide' }
        ],
        fixed: []
      }
    },
    {
      version: '2.4.1',
      date: '2026-12-10',
      items: {
        new: [
          'Experimental fight rules (Settings): try a newer combat model that matches recorded fights more closely.'
        ],
        improved: [
          'Clearer boon pick counts, with a quick fix when the planner and your game disagree.',
          'Better Executioner and Berserker advice for the corrupted run.'
        ],
        fixed: [
          'Capped upgrades like Lighter Blade are no longer over-recommended.',
          'Enemy spawn rates rebalanced to more closely match the game.',
          'Check in no longer stretches across wide monitors.'
        ]
      }
    },
    {
      version: '2.4.0',
      date: '2026-12-10',
      items: {
        new: [
          'Check in: one button to update your best wave and everything you hold after time away. It shows when you last checked in, turns gold when your check-in interval has passed, and red once you\'ve been away longer than the offline limit.',
          'Gifts: log the gifts you claim when you check in, and the Stats tab tells you when the next one should be ready.',
          'Number format: show numbers like the game\'s Standard, Scientific or Engineering notation (Settings → Appearance), and type them in any of these formats.'
        ],
        improved: [
          'Buy buttons appear on every upgrade you can afford, in order, including ones your income since your last check-in should have paid for.',
          'The Stats tab shows your income, levels bought, what\'s left to max and how many upgrades you\'ll max by event end, for the Refinery, Training and Snowflakes.',
          'New boon picks from a higher best wave are added before the forecast updates, so it always matches your build.',
          'Upgrade Priority is easier to read at a glance, and you can change your snowflake plan right on the Snowflakes tab.',
          'Fully maxed Refinery sections fold away and are marked Maxed.',
          'The Guide is arranged by tab, with shorter topics and new sections on Privacy and the snowflake priority. Tapping ? in Check in shows help right there.',
          'Tidier Plan and Settings tabs, and a clearer first-time setup.',
          'In the corrupted run, coins, snowflakes and every upgrade and tab that shows them use the game\'s corrupted icons.'
        ],
        fixed: [
          'Raising your best wave no longer pushes the forecast later.',
          'Unlock a Boon costs for corrupted ranks 6 to 10 now match the game.',
          'Buttons no longer wrap onto two lines on small phones.'
        ]
      }
    },
    {
      version: '2.3.0',
      date: '2026-12-10',
      items: {
        new: [
          'Rewards tab: see every reward for the normal and corrupted runs, what you\'ve already earned, and totals by world. You can keep upcoming rewards a surprise, like the game does.',
          'Before you corrupt, the planner checks your snowflakes and tells you how much Auto Catch to buy first, since it carries over.'
        ],
        improved: [
          'Clearer Playstyle questions about how long the game is open each day.',
          'Maxed upgrades, training nodes and boons now show a green ✓, and partly levelled ones a gold edge with a progress fill, so it\'s easy to see what\'s left.',
          'The planning banner now shows how far along it is: which run, day or gem-check forecast it is on (for example "day 5 of 22").',
          'The Share tab is now Feedback: send your build along with any problems or ideas. The Guide has also been checked and updated.',
          'Direct links to the Guide, What\'s new and Feedback pages, handy for sharing.',
          'Highest before event end: results past about Wave 650 are marked as a ballpark, since there isn\'t enough player data there yet. The planner is built to get you every reward, up to Wave 500.',
          'Upgrade Priority stays up to date when you change settings, update your resources or buy upgrades, without reshuffling while you\'re still buying.',
          'New Automatic snowflake plan picks the best way to spend snowflakes for your goal, always getting your rewards first.',
          'New Founder setting: forecasts now account for the 12 h offline limit (24 h for Founders).',
          'Training tree choice nodes now show which one is locked, and setup lets you simply pick one.'
        ],
        fixed: [
          'The planner no longer recommends upgrades that add nothing just because something they unlock is useful (for example Miner\'s Grit after Shiny Decorations), so forecasts reach your goal sooner.',
          'Forecasts no longer stop early on late-game builds, and they run about 3× faster.',
          'While saving for a big upgrade, the planner could suggest a cheaper one with worse value per coin first (for example Vitality before Bigger Body, which gives twice the HP). Cheap upgrades bought while saving now follow value order.',
          'Late-game forecasts were too pessimistic; Wave 500 estimates are now closer to what players actually reach.',
          'Training tree: Prospector and Keen Eye need only 3 levels of Strength or Swiftness (was 5), as the game shows.',
          'Feedback: an empty build (best wave 1, nothing bought) can no longer be sent; the button stays greyed out with a note to enter your build first.'
        ]
      }
    },
    {
      version: '2.2.3',
      date: '2026-12-10',
      items: {
        improved: [
          'Training tree: smarter unlock paths. When the next row can be opened from two different nodes, the planner picks the one that gives you more useful stats.'
        ]
      }
    },
    {
      version: '2.2.2',
      date: '2026-12-09',
      items: {
        improved: [
          'Credits: the Idle Obelisk Miner Wiki and its contributors are credited as a source, under the wiki\'s CC BY-NC-SA 4.0 licence.'
        ],
        fixed: [
          'Pressing Buy or Bought for a rank you already have (for example on a list that hadn\'t refreshed yet) no longer takes the cost a second time.'
        ]
      }
    },
    {
      version: '2.2.1',
      date: '2026-12-09',
      items: {
        improved: [
          'First-time setup: Max all asks for a second tap before setting a whole section to max.',
          'Ore income estimates use updated spawn odds for each ore type.',
          'Share tab: more of the "While you were away" summary can be entered (enemies, bosses, retreats, snowflakes, ores and bars), the time away is typed the way the game shows it (46m 34s), and amounts like 578k are understood.'
        ]
      }
    },
    {
      version: '2.2.0',
      date: '2026-12-09',
      items: {
        new: [
          'Help tab with a short Guide to the planner. Tap a ? next to anything confusing to jump to its explanation, then Back to return. What\'s new and Credits are in Help too.',
          'Playstyle settings: Tap ore nodes while live, and Snowflake plan (Best overall progress, or Passives first).',
          'Share tab: optional extra details from the game, plus your best wave and resource history, to help tune the estimates. Nothing is sent unless you press Share.'
        ],
        improved: [
          'Forecasts are closer to real player progress.',
          'Event start and end times are shown in your time zone.',
          'Wide screens: tabs fit on one row, and Boons uses the same two-column layout as Training and Snowflakes.',
          'Importing a build code is more forgiving of copy and paste changes.'
        ],
        fixed: [
          'Boon picks in the corrupted run now match the game, so Max HP and Attack line up with your in-game stats.',
          'Phones: tapping a number box selects its value, the next button moves to the next box, and the training tree no longer jumps to the top.',
          'Keyboard: clearer focus highlight, and Tab no longer jumps back to the top of the page.'
        ]
      }
    },
    {
      version: '2.1.0',
      date: '2026-12-09',
      items: {
        new: ['First-time setup: answer a few questions and copy your ranks from the game section by section, with Max all and Clear for each section. Run it again any time from Settings.']
      }
    },
    {
      version: '2.0.0',
      date: '2026-12-09',
      intro: 'Everything new since version 1.0.',
      items: [
        'Event Goal: plan for Wave 100, corrupted Wave 500, or the highest wave you can reach before the event ends, with a forecast graph and a reminder to corrupt at W100.',
        'Upgrade Priority on the Plan, Refinery, Training and Snowflakes tabs: your next 10 upgrades in order, with anything they need listed first, and a Buy button that records each rank.',
        'All your resources in one place at the top of the Plan tab, with an Update button.',
        'Stats tab: your stats like the in-game panel, enemy stats at any wave, how far your runs reach, event coins per hour, smelting and snowfall.',
        'Refinery: locked upgrades shown clearly, a crafting helper for ore and gems on hand, and when to switch off auto gem refining.',
        'Training tree with a node editor, automatic path filling and warnings when a node falls below its unlock requirement.',
        'Snowflakes: passive upgrades first, pets planned where they pay off, and Auto Catch valued for carrying over into the corrupted run.',
        'Boon priority weights based on your current boons and how many of each boon are left in the pool.',
        'Gems: don\'t spend, minimum for your goal, every gem upgrade, or a custom limit.',
        'Themes (Event, Light, Dark) and accessibility options: text size, readable fonts, high contrast, colour-blind palettes, reduced motion and extra spacing.',
        'Save codes to move your planner between devices',
        'Builds can be shared with the developer to help improve the simulation models.',
      ]
    }
  ];
  APP.VERSION = APP.CHANGELOG[0].version;
})(typeof window !== 'undefined' ? window : globalThis);
