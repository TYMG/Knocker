import { linkSeat, listPlayers, removePlayer, resetPlayerPassword } from './playerAdmin.js';
import { answerInvite, cancelInvite, myInvites, startTeam } from './playerTeams.js';
import { changePassword, createPlayer, deleteMe, getCareer, getMe, loginPlayer, resetFinish, resetStart, updateMe } from './players.js';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { archiveNow, emptyTrash, getPastSeason, listSeasons, seasonAdmin } from './seasons.js';
import { adminLogin, approveTeam, confirmTwoStep, startTwoStep, purgeExpired, removeTeam, renameTeam } from './admin.js';
import { sameSecret } from './auth.js';
import { adminEnterScore, adminFinalsScore, createUpload, login, register, submitScore } from './handlers.js';
import { getLeague, postAction } from './leagueApi.js';
import { setupLeague, startOver } from './leagueAdmin.js';
import { soloConfirm, soloConfirmStart, soloTexts, teamConfirm, teamConfirmStart } from './phoneCheck.js';
import { adminRemoveSolo, joinWaitlist, pairWaitlist, soloAnswer, soloAsk, soloCancelAsk, soloLeave, soloLogin, soloSwipe, soloSubAnswer, soloSubList } from './waitlist.js';
import { changePin, finishSetup, resetPin, changeTeamPhoto, renameMyTeam } from './pin.js';
import { sendCheckInReminders } from './reminders.js';
import { forgetAfterSeason } from './retention.js';
import { runLeagueClock } from './leagueClock.js';
import { pushKey, subscribe, unsubscribe, sendLastCall } from './push.js';
import { setTeamTexts, smsStatus, smsTest, teamTexts } from './sms.js';
import { env, HttpError, json } from './util.js';

type Route = (event: APIGatewayProxyEventV2) => Promise<unknown>;

// "201" marks routes that create something.
const routes: Record<string, { run: Route; status?: 201 }> = {
  'POST /api/uploads': { run: createUpload },
  'POST /api/teams': { run: register, status: 201 },
  'POST /api/login': { run: login },
  'POST /api/scores': { run: submitScore, status: 201 },
  'GET /api/health': { run: async () => ({ ok: true }) },
  'POST /api/admin/login': { run: adminLogin },
  'POST /api/admin/2fa/start': { run: startTwoStep },
  'POST /api/admin/2fa/confirm': { run: confirmTwoStep },
  'GET /api/admin/sms': { run: smsStatus },
  'POST /api/admin/sms/test': { run: smsTest },
  'GET /api/me/texts': { run: teamTexts },
  'POST /api/me/texts': { run: setTeamTexts },
  'POST /api/me/photo': { run: changeTeamPhoto },
  'POST /api/me/name': { run: renameMyTeam },
  'POST /api/me/texts/confirm-start': { run: teamConfirmStart },
  'POST /api/me/texts/confirm': { run: teamConfirm },
  'GET /api/solo/texts': { run: soloTexts },
  'POST /api/solo/texts/confirm-start': { run: soloConfirmStart },
  'POST /api/solo/texts/confirm': { run: soloConfirm },
  'POST /api/me/pin': { run: changePin },
  'GET /api/league': { run: getLeague },
  'POST /api/league/action': { run: postAction },
  'POST /api/admin/league/setup': { run: setupLeague, status: 201 },
  'POST /api/admin/scores': { run: adminEnterScore, status: 201 },
  'POST /api/admin/finals/score': { run: adminFinalsScore },
  'POST /api/waitlist': { run: joinWaitlist, status: 201 },
  'POST /api/admin/waitlist/pair': { run: pairWaitlist, status: 201 },
  'POST /api/admin/waitlist/remove': { run: adminRemoveSolo },
  'POST /api/solo/login': { run: soloLogin },
  'GET /api/push/key': { run: pushKey },
  'POST /api/push/subscribe': { run: subscribe },
  'POST /api/push/unsubscribe': { run: unsubscribe },
  'POST /api/me/setup': { run: finishSetup },
  'POST /api/solo/swipe': { run: soloSwipe },
  'POST /api/solo/ask': { run: soloAsk },
  'POST /api/solo/sub-list': { run: soloSubList },
  'POST /api/solo/sub-answer': { run: soloSubAnswer },
  'POST /api/solo/cancel-ask': { run: soloCancelAsk },
  'POST /api/solo/answer': { run: soloAnswer },
  'POST /api/solo/leave': { run: soloLeave },
  'POST /api/admin/league/start-over': { run: startOver },
  'GET /api/seasons': { run: listSeasons },
  'POST /api/admin/seasons/archive': { run: archiveNow },
  'POST /api/players': { run: createPlayer, status: 201 },
  'POST /api/players/login': { run: loginPlayer },
  'POST /api/players/reset/start': { run: resetStart },
  'POST /api/players/reset': { run: resetFinish },
  'GET /api/players/me': { run: getMe },
  'POST /api/players/me': { run: updateMe },
  'POST /api/players/me/password': { run: changePassword },
  'POST /api/players/me/delete': { run: deleteMe },
  'POST /api/players/team': { run: startTeam, status: 201 },
  'GET /api/players/invites': { run: myInvites },
  'POST /api/players/invites/answer': { run: answerInvite },
  'POST /api/players/invites/cancel': { run: cancelInvite },
  'GET /api/admin/players': { run: listPlayers }
};


// POST /api/admin/teams/{teamId}/approve, /remove and /reset-pin. Team IDs are short slugs
// made from the team name ("left-and-right").
const TEAM_ACTION = /^POST \/api\/admin\/teams\/([a-z0-9-]{1,40})\/(approve|remove|reset-pin|rename|link-seat)$/;
const PLAYER_ADMIN = /^POST \/api\/admin\/players\/(pl-[a-z0-9-]{1,60})\/(reset-password|remove)$/;
// Past seasons, known by the date of their first night: GET /api/seasons/{id}, and
// POST /api/admin/seasons/{id}/photo|delete|restore.
const PLAYER_GET = /^GET \/api\/players\/(pl-[a-z0-9-]{1,60})$/;
const SEASON_GET = /^GET \/api\/seasons\/(\d{4}-\d{2}-\d{2})$/;
const SEASON_ACTION = /^POST \/api\/admin\/seasons\/(\d{4}-\d{2}-\d{2})\/(photo|delete|restore)$/;

/** Schedules invoke the function with one of these instead of a web request (see infra). */
interface ScheduledTask { task: 'purge' | 'reminders' }

function isTask(event: APIGatewayProxyEventV2 | ScheduledTask): event is ScheduledTask {
  // API Gateway events always carry requestContext, so a web request can never look like this.
  const task = (event as ScheduledTask).task;
  return (task === 'purge' || task === 'reminders') && !('requestContext' in event);
}

/**
 * The site's front door (CloudFront) checks the demo password and then adds a secret header
 * when it passes a request on. Anything without that header came around the front door.
 */
function cameThroughFrontDoor(event: APIGatewayProxyEventV2): boolean {
  const given = event.headers?.['x-origin-verify'];
  return typeof given === 'string' && sameSecret(given, env('ORIGIN_SECRET'));
}

export async function handler(event: APIGatewayProxyEventV2 | ScheduledTask): Promise<APIGatewayProxyStructuredResultV2 | Record<string, unknown>> {
  if (isTask(event)) {
    if (event.task === 'reminders') {
      // The league clock (a backstop, in case nobody has the app open): open or close tonight's
      // night and forfeit run-out turns when they're due, then the check-in reminder.
      const changes = await runLeagueClock();
      if (changes) console.log('League clock changes', changes);
      const sent = await sendCheckInReminders();
      if (!sent.skipped) console.log('Check-in reminders', JSON.stringify(sent));
      const lastCall = await sendLastCall();
      if (!lastCall.skipped) console.log('Last call', JSON.stringify(lastCall));
      return { ...sent };
    }
    const result = await purgeExpired();
    console.log('Purged unapproved sign-ups', JSON.stringify(result));
    // 30 days after the finals: phone numbers and other personal details go (retention.ts).
    const forgot = await forgetAfterSeason();
    // Past seasons in the trash for over 30 days are deleted for good.
    const emptied = await emptyTrash();
    if (emptied) console.log('Emptied the season trash', emptied);
    if (!('skipped' in forgot)) console.log('Forgot personal details after the season', JSON.stringify(forgot));
    return { ...result, forgot };
  }
  if (!event.requestContext?.http) return json(400, { error: 'Not found.' });
  if (!cameThroughFrontDoor(event)) return json(403, { error: 'Not found.' });

  const key = `${event.requestContext.http.method} ${event.rawPath.replace(/\/+$/, '')}`;
  try {
    const route = routes[key];
    if (route) return json(route.status ?? 200, await route.run(event));
    const playerAct = PLAYER_ADMIN.exec(key);
    if (playerAct) return json(200, playerAct[2] === 'remove' ? await removePlayer(event, playerAct[1]!) : await resetPlayerPassword(event, playerAct[1]!));
    const career = PLAYER_GET.exec(key);
    if (career) return json(200, await getCareer(event, career[1]!));
    const past = SEASON_GET.exec(key);
    if (past) return json(200, await getPastSeason(event, past[1]!));
    const seasonAct = SEASON_ACTION.exec(key);
    if (seasonAct) return json(200, await seasonAdmin(event, seasonAct[1]!, seasonAct[2] as 'photo' | 'delete' | 'restore'));
    const action = TEAM_ACTION.exec(key);
    if (action) {
      const [, teamId, verb] = action;
      if (verb === 'reset-pin') return json(200, await resetPin(event, teamId));
      if (verb === 'rename') return json(200, await renameTeam(event, teamId));
      if (verb === 'link-seat') return json(200, await linkSeat(event, teamId));
      return json(200, verb === 'approve' ? await approveTeam(event, teamId) : await removeTeam(event, teamId));
    }
    return json(404, { error: 'Not found.' });
  } catch (err) {
    if (err instanceof HttpError) return json(err.status, { error: err.message });
    console.error(err);
    return json(500, { error: 'Something went wrong on our side. Try again in a moment.' });
  }
}
