/**
 * GIO INTEL WORKER
 * Ground Intelligence Sensor
 * Reports reality and escalates mission contradictions
 */

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });

export default {
  async fetch(request, env) {

    const url = new URL(request.url);

    if (url.pathname === "/gio/report" && request.method === "POST") {
      try {

        const body = await request.json();

        const {
          mission_id,
          aircraft_on_ramp,
          crew_present,
          fuel_truck_present,
          notes
        } = body;

        if (!mission_id) {
          return json({ error: "mission_id required" }, 400);
        }

        const report_id = crypto.randomUUID();

        /* =====================================================
           WRITE GROUND INTEL TO D1
        ===================================================== */

        await env.schema.prepare(`
          INSERT INTO ground_intel_reports (
            report_id,
            mission_id,
            aircraft_on_ramp,
            crew_present,
            fuel_truck_present,
            contradiction_flag,
            notes
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          report_id,
          mission_id,
          aircraft_on_ramp ? 1 : 0,
          crew_present ? 1 : 0,
          fuel_truck_present ? 1 : 0,
          0,
          notes || null
        )
        .run();


        /* =====================================================
           FOUR PILLARS CHECK
        ===================================================== */

        const aircraftMissing = !aircraft_on_ramp;
        const crewMissing = !crew_present;

        const criticalFailure = aircraftMissing || crewMissing;


        /* =====================================================
           ESCALATE TO MISSION BRAIN
        ===================================================== */

        if (criticalFailure) {

          const missionId = env.MISSION_STATE.idFromName(mission_id);
          const missionStub = env.MISSION_STATE.get(missionId);

          const event = {
            id: crypto.randomUUID(),
            type: "MISSION_STATUS_CHANGED",

            actor: {
              system: "GIO",
              org: "ground-intel"
            },

            version: Date.now(),

            payload: {
              nextState: "cancelled",
              reason: aircraftMissing
                ? "Aircraft missing on ramp"
                : "Crew missing on site",
              gio_report: report_id
            }
          };

          await missionStub.fetch("https://mission/mission/event", {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify(event)
          });

        }

        return json({
          ok: true,
          report_id,
          escalation: criticalFailure
        });

      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    return new Response("GIO Intel Worker Online");
  }
};
