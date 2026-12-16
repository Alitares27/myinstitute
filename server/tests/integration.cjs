const { test, before, after } = require("node:test");
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
const bcrypt = require("bcryptjs"), jwt = require("jsonwebtoken");
process.env.JWT_SECRET = "isolated-postgres-integration-secret";
process.env.DATABASE_URL = "postgresql://isolated:isolated@localhost:1/never-connected";
process.env.PORT = "0";
const { pool } = require("../dist/models/db");
let db, server, base;
const sqlCalls = [];
const fixtures = { 1: { role: "admin" }, 2: { role: "teacher" }, 3: { role: "teacher" }, 42: { role: "student" }, 43: { role: "student" } };
const hash = bcrypt.hashSync("test-password", 4);
function token(id = 1, extra = {}) { const { sessionFingerprint } = require("../dist/middleware/auth"); return jwt.sign({ id, role: fixtures[id].role, tokenVersion: id === 2 || id === 3 ? 2 : 1, session: sessionFingerprint(hash), ...extra }, process.env.JWT_SECRET, { expiresIn: "1h" }); }
async function request(route, { id = 1, method = "GET", body, auth, headers = {} } = {}) {
    const response = await fetch(base + route, { method, headers: { ...(id ? { Authorization: `Bearer ${auth || token(id)}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const data = await response.json(); return { status: response.status, data };
}
before(async () => {
    db = new PGlite(); await db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
    const migration = fs.readFileSync(path.join(__dirname, "../migrations/security_and_history.sql"), "utf8");
    await db.exec(migration); await db.exec(migration);
    const agendasMigration = fs.readFileSync(path.join(__dirname, "../migrations/baptism_agendas.sql"), "utf8");
    await db.exec(agendasMigration); await db.exec(agendasMigration);
    const activityColorMigration = fs.readFileSync(path.join(__dirname, "../migrations/activity_color.sql"), "utf8");
    await db.exec(activityColorMigration); await db.exec(activityColorMigration);
    await db.exec(fs.readFileSync(path.join(__dirname, "../migrations/leader_permissions.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(__dirname, "../migrations/session_hardening.sql"), "utf8"));
    const notificationsMigration=fs.readFileSync(path.join(__dirname,"../migrations/notifications.sql"),"utf8");
    await db.exec(notificationsMigration);await db.exec(notificationsMigration);
    const financialRoleMigration=fs.readFileSync(path.join(__dirname,"../migrations/financial_role.sql"),"utf8");
    await db.exec(financialRoleMigration);await db.exec(financialRoleMigration);
    const speechMigration=fs.readFileSync(path.join(__dirname,"../migrations/speech_references.sql"),"utf8");await db.exec(speechMigration);await db.exec(speechMigration);
    for (const [id, user] of Object.entries(fixtures)) await db.query("INSERT INTO users(id,name,email,password,role) VALUES($1,$2,$3,$4,$5)", [Number(id), `Member ${id}`, `user${id}@test.invalid`, hash, user.role]);
    await db.exec("UPDATE users SET permissions=ARRAY['asistencia','calificaciones','inscripciones','miembros','panel','maestros'] WHERE role='teacher'");
    await db.exec(`INSERT INTO teachers(id,user_id,specialty) VALUES(5,2,'A'),(6,3,'B');
 INSERT INTO students(id,user_id) VALUES(7,42),(8,43);
 INSERT INTO courses(id,title,teacher_id) VALUES(1,'Assigned course',5),(2,'Other course',6);
 INSERT INTO enrollments(student_id,course_id) VALUES(7,1),(8,2);
 INSERT INTO topics(id,course_id,title) VALUES(1,1,'Own topic'),(2,2,'Private topic');
 INSERT INTO attendance(student_id,course_id,date,status,topic_id) VALUES(7,1,'2026-01-01','Present',1),(7,1,'2026-01-02','Present',1),(7,1,'2026-01-03','Absent',1),(8,2,'2026-01-01','Present',2);
 INSERT INTO grades(student_id,course_id,grade,grade_type) VALUES(7,1,80,'examen'),(8,2,90,'examen');
 INSERT INTO temples(id,name,status) VALUES(1,'Temple','operating');
 INSERT INTO temple_trips(id,temple_id,trip_date,status,cost) VALUES(1,1,'2999-12-01','programado',100);
 INSERT INTO temple_attendance(id,user_id,trip_id,register_date,advance_payment,pending_payment) VALUES(10,42,1,'2026-01-01',50,50),(11,43,1,'2026-01-01',0,100);
 INSERT INTO temple_amortizations(id,attendance_id,payment_amount,payment_date,payment_type) VALUES(20,10,20,'2026-01-01','efectivo'),(21,10,10,'2026-01-02','transferencia');
 SELECT setval(pg_get_serial_sequence('temple_attendance','id'),11);SELECT setval(pg_get_serial_sequence('temple_amortizations','id'),21);`);
    pool.query = (sql, params = []) => { sqlCalls.push([sql, params]); return db.query(sql, params); };
    pool.connect = async () => ({ query: (sql, params) => db.query(sql, params), release() { } });
    const { startServer } = require("../dist/index"); server = await startServer(); if (!server.listening) await new Promise(resolve => server.once("listening", resolve)); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); if (db) await db.close(); await pool.end(); });
test('speech catalog validates official references, restricts writes and persists speaker assignments',async()=>{
    assert.equal((await request('/api/speakers/members',{id:null})).status,401);
    assert.equal((await request('/api/speakers/members',{id:42})).status,403);
    const directory=await request('/api/speakers/members');assert.equal(directory.status,200);
    assert.equal(directory.data.length,(await db.query('SELECT COUNT(*)::int AS total FROM users')).rows[0].total);
    assert.ok(directory.data.some(member=>member.id===1));assert.ok(directory.data.some(member=>member.id===2));
    assert.ok(directory.data.some(member=>member.id===42));assert.ok(!directory.data.some(member=>member.id===7));
    assert.ok(directory.data.every(member=>Object.keys(member).sort().join(',')==='id,name'));
    assert.equal((await request('/api/speakers/catalog',{id:null})).status,401);
    assert.equal((await request('/api/speakers/catalog',{id:2})).status,403);
    const catalog=await request('/api/speakers/catalog');assert.equal(catalog.status,200);assert.equal(catalog.data.length,3);
    const reference=catalog.data[0];
    const draft={title:'Referencia de prueba',author:'Autor',conference:'Abril de 2024',url:'https://www.churchofjesuschrist.org/study/general-conference/2024/04/99test?lang=eng&id=p1',topics:['Fe','Servicio']};
    for(const url of ['https://evil.test/study/general-conference/2024/04/99test','javascript:alert(1)','https://www.churchofjesuschrist.org.evil.test/study/general-conference/2024/04/99test','https://www.churchofjesuschrist.org/study/general-conference/topics/faith','https://user@www.churchofjesuschrist.org/study/general-conference/2024/04/99test'])assert.equal((await request('/api/speakers/catalog',{method:'POST',body:{...draft,url}})).status,400);
    assert.equal((await request('/api/speakers/catalog',{id:42,method:'POST',body:draft})).status,403);
    await db.exec("UPDATE users SET permissions=array_append(permissions,'discursantes') WHERE id=2");
    const teacherAuth=token(2,{tokenVersion:(await db.query('SELECT token_version FROM users WHERE id=2')).rows[0].token_version});
    assert.equal((await request('/api/speakers/catalog',{id:2,auth:teacherAuth})).status,200);
    assert.equal((await request('/api/speakers/catalog',{id:2,auth:teacherAuth,method:'POST',body:draft})).status,403);
    const created=await request('/api/speakers/catalog',{method:'POST',body:draft});assert.equal(created.status,201);assert.match(created.data.url,/\?lang=spa$/);
    assert.equal((await request('/api/speakers/catalog',{method:'POST',body:draft})).status,409);
    let speakerId;
    const tema=(await db.query("INSERT INTO temas(title) VALUES('Fe') RETURNING id")).rows[0].id;
    try{
      const body={member_id:42,tema_id:tema,speech_title:'Texto ignorado',time:10,date:'2026-11-25',speech_reference_id:reference.id};
      assert.equal((await request('/api/speakers',{method:'POST',body:{...body,speech_reference_id:999999}})).status,400);
      const assigned=await request('/api/speakers',{method:'POST',body});assert.equal(assigned.status,201);speakerId=assigned.data.id;assert.equal(assigned.data.speech_title,reference.title);
      const list=(await request('/api/speakers')).data.find(row=>row.id===speakerId);assert.equal(list.speech_url,reference.url);assert.equal(list.speech_author,reference.author);assert.equal(list.speech_conference,reference.conference);
      assert.equal((await request(`/api/speakers/${speakerId}`,{method:'PUT',body:{...body,completed:'No',speech_reference_id:created.data.id}})).status,200);
      assert.equal((await request('/api/speakers')).data.find(row=>row.id===speakerId).speech_url,created.data.url);
      assert.equal((await request(`/api/speakers/${speakerId}`,{method:'PUT',body:{...body,speech_reference_id:'',speech_title:'Discurso libre',completed:'No'}})).data.speech_reference_id,null);
    }finally{
      if(speakerId)await db.query('DELETE FROM speakers WHERE id=$1',[speakerId]);
      await db.query('DELETE FROM temas WHERE id=$1',[tema]);await db.query('DELETE FROM speech_references WHERE id=$1',[created.data.id]);
      await db.exec("UPDATE users SET permissions=array_remove(permissions,'discursantes') WHERE id=2;UPDATE users SET token_version=2 WHERE id=2");
    }
});

test('dashboard cards scope courses to each account and return only the nearest permitted trip',async()=>{
    assert.equal((await request('/api/dashboard-cards',{id:null})).status,401);
    const teacher=await request('/api/dashboard-cards',{id:2});assert.equal(teacher.status,200);
    assert.deepEqual(teacher.data.courses.map(c=>c.title),['Assigned course']);assert.equal(teacher.data.trip,null);
    const student=await request('/api/dashboard-cards',{id:42});assert.equal(student.status,200);
    assert.deepEqual(student.data.courses.map(c=>c.title),['Assigned course']);
    const other=await request('/api/dashboard-cards',{id:43});assert.deepEqual(other.data.courses.map(c=>c.title),['Other course']);
    await db.exec("INSERT INTO users(id,name,email,password,role,permissions) SELECT 900090,'Financial cards','cards@test.invalid',password,'finance',ARRAY['panel','reservar-viajes'] FROM users WHERE id=1; INSERT INTO temple_trips(id,temple_id,trip_date,status,cost) VALUES(900090,1,'2998-01-01','programado',80),(900091,1,'2997-01-01','cancelado',80),(900092,1,'2000-01-01','programado',80)");
    const auth=token(1,{id:900090,role:'finance'});
    try{
      const finance=await request('/api/dashboard-cards',{auth});assert.equal(finance.status,200);assert.equal(finance.data.trip.id,900090);assert.deepEqual(finance.data.courses,[]);
      await db.exec("UPDATE users SET permissions=ARRAY['panel'] WHERE id=900090");
      const currentAuth=async()=>token(1,{id:900090,role:'finance',tokenVersion:(await db.query('SELECT token_version FROM users WHERE id=900090')).rows[0].token_version});
      assert.equal((await request('/api/dashboard-cards',{auth:await currentAuth()})).data.trip,null);
      await db.exec("UPDATE users SET permissions=ARRAY['reservar-viajes'] WHERE id=900090");
      assert.equal((await request('/api/dashboard-cards',{auth:await currentAuth()})).status,403);
    }finally{await db.exec('DELETE FROM temple_trips WHERE id IN (900090,900091,900092);DELETE FROM users WHERE id=900090');}
});

test("real PostgreSQL migration is idempotent and adds revocation, archive and audit fields", async () => {
    const result = await db.query("SELECT auth_version FROM users WHERE id=1"); assert.equal(result.rows[0].auth_version, 0);
    assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM financial_events")).rows[0].count, 0);
});
test("financial role manages selected pages, records payments and cannot escalate accounts",async()=>{
    assert.equal((await db.query("SELECT 1 FROM pg_constraint WHERE conrelid='users'::regclass AND conname='users_role_check'")).rows.length,0);
    await db.exec("SELECT setval(pg_get_serial_sequence('users','id'),(SELECT max(id) FROM users));SELECT setval(pg_get_serial_sequence('students','id'),(SELECT max(id) FROM students));SELECT setval(pg_get_serial_sequence('temples','id'),(SELECT max(id) FROM temples));SELECT setval(pg_get_serial_sequence('temple_trips','id'),(SELECT max(id) FROM temple_trips));SELECT setval(pg_get_serial_sequence('temple_amortizations','id'),(SELECT max(id) FROM temple_amortizations));");
    const data={name:'Finance staff',email:'finance@test.invalid',role:'finance',password:'test-password',permissions:['panel','miembros','templos','viajes-templo','reservar-viajes','pagos-templos','auditorias']};
    const created=await request('/api/users',{method:'POST',body:data});assert.equal(created.status,201,JSON.stringify(created.data));
    const fid=created.data.user.id;let memberId,templeId,tripId,reservationId;
    const login=await request('/api/users/login',{id:null,method:'POST',body:{email:data.email,password:data.password}});assert.equal(login.status,200);const auth=login.data.token;
    const finance=(path,options={})=>request(path,{...options,auth});
    try{
      assert.equal((await finance('/api/users/me')).data.role,'finance');
      assert.equal((await finance('/api/users/members')).status,200);
      assert.equal((await finance('/api/activities')).status,403);
      assert.equal((await finance('/api/teachers')).status,403);
      assert.equal((await finance('/api/security-events')).status,403);
      assert.equal((await finance('/api/notifications/settings')).status,403);
      const member=await finance('/api/users',{method:'POST',body:{name:'Managed member',email:'managed@test.invalid',password:'test-password',role:'student'}});
      assert.equal(member.status,201,JSON.stringify(member.data));memberId=member.data.user.id;
      const edit={name:'Updated member',email:'managed@test.invalid',role:'student',telefono:'12345'};
      assert.equal((await finance(`/api/users/${memberId}`,{method:'PUT',body:edit})).status,200);
      for(const role of ['admin','teacher','finance'])assert.equal((await finance(`/api/users/${memberId}`,{method:'PUT',body:{...edit,role}})).status,403);
      assert.equal((await finance(`/api/users/${memberId}`,{method:'PUT',body:{...edit,password:'changed-password'}})).status,403);
      assert.equal((await finance('/api/users/1',{method:'PUT',body:edit})).status,403);
      assert.equal((await finance(`/api/users/${memberId}`,{method:'DELETE'})).status,403);
      assert.equal((await request('/api/users',{method:'POST',body:{...data,email:'badfinance@test.invalid',permissions:['asistencia']}})).status,400);
      const temple=await finance('/api/temples',{method:'POST',body:{name:'Finance temple'}});assert.equal(temple.status,201);templeId=temple.data.id;
      const trip=await finance('/api/temple-trips',{method:'POST',body:{temple_id:templeId,date:'2999-12-02',cost:100}});assert.equal(trip.status,201,JSON.stringify(trip.data));tripId=trip.data.id;
      const reservation=await finance('/api/trip-reservations',{method:'POST',body:{user_id:memberId,trip_id:tripId,register_date:'2026-11-20',initial_payment:0}});assert.equal(reservation.status,201,JSON.stringify(reservation.data));reservationId=reservation.data.id;
      const payment=await finance('/api/temple-amortizations',{method:'POST',body:{attendance_id:reservationId,payment_amount:20,payment_date:'2026-11-20',payment_type:'efectivo'}});assert.equal(payment.status,201,JSON.stringify(payment.data));
      assert.equal((await finance('/api/temple-amortizations/report')).status,200);
      assert.equal((await finance('/api/trip-reservations/report')).status,200);
      assert.equal((await finance('/api/temple-amortizations/events')).status,200);
      const own=await request(`/api/users/${fid}`,{method:'PUT',body:{...data,permissions:['miembros']}});assert.equal(own.status,200);
      assert.equal((await finance('/api/temple-amortizations')).status,401);
      const newLogin=await request('/api/users/login',{id:null,method:'POST',body:{email:data.email,password:data.password}});
      for(const path of ['/api/temple-amortizations','/api/trip-reservations','/api/temple-trips','/api/temples'])assert.equal((await request(path,{auth:newLogin.data.token})).status,403,path);
      assert.equal((await request('/api/users/members',{auth:newLogin.data.token})).status,200);
    }finally{
      if(reservationId){await db.query('DELETE FROM financial_events WHERE reservation_id=$1',[reservationId]);await db.query('DELETE FROM temple_amortizations WHERE attendance_id=$1',[reservationId]);await db.query('DELETE FROM temple_attendance WHERE id=$1',[reservationId]);}
      if(tripId)await db.query('DELETE FROM temple_trips WHERE id=$1',[tripId]);if(templeId)await db.query('DELETE FROM temples WHERE id=$1',[templeId]);
      if(memberId){await db.query('DELETE FROM students WHERE user_id=$1',[memberId]);await db.query('DELETE FROM users WHERE id=$1',[memberId]);}
      await db.query('DELETE FROM users WHERE id=$1',[fid]);
    }
});

test("notifications persist settings and read state without exposing private meetings or restricted modules", async () => {
    assert.equal((await request('/api/notifications',{id:null})).status,401);
    assert.equal((await request('/api/notifications/settings',{id:2})).status,403);
    const config=(await request('/api/notifications/settings')).data;
    assert.equal(config.activity_days,7);assert.equal(config.meeting_days,3);assert.equal(config.attendance_day,6);assert.equal(config.attendance_time,'19:00:00');
    assert.equal((await request('/api/notifications/settings',{method:'PUT',body:{...config,activity_days:-1,attendance_time:'19:00'}})).status,400);
    assert.equal((await request('/api/notifications/settings',{method:'PUT',body:{...config,time_zone:'Invalid/Zone',attendance_time:'19:00'}})).status,400);
    assert.equal((await request('/api/notifications/settings',{method:'PUT',body:{...config,attendance_time:'18:30'},id:2})).status,403);
    await db.exec(`INSERT INTO activity_plans(id,activity_name,activity_datetime) VALUES
      (900001,'Upcoming activity',(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')+interval '6 days'),
      (900002,'Outside window',(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')+interval '20 days');
      INSERT INTO meetings(id,title,meeting_date,start_time,created_by,status) VALUES
      (900001,'Invited council',(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date+2,'19:00',1,'scheduled'),
      (900002,'Private council',(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date+2,'19:00',1,'scheduled'),
      (900003,'Cancelled council',(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date+2,'19:00',1,'cancelled');
      INSERT INTO meeting_attendees(meeting_id,user_id) VALUES(900001,42);`);
    try {
      const mine=await request('/api/notifications',{id:42});assert.equal(mine.status,200);
      assert.equal((await request('/api/notifications/plan',{id:null})).status,401);
      const plan=await request('/api/notifications/plan',{id:42});assert.equal(plan.status,200);
      assert.ok(plan.data.some(row=>row.body==='Outside window'));
      assert.ok(plan.data.some(row=>row.body==='Invited council'));
      assert.ok(!plan.data.some(row=>['Private council','Cancelled council'].includes(row.body)));
      const adminPlan=await request('/api/notifications/plan');assert.equal(adminPlan.status,200);
      const weekly=adminPlan.data.filter(row=>row.key.startsWith('attendance:'));assert.ok(weekly.length>=12);
      for(const row of weekly){const local=new Intl.DateTimeFormat('en-US',{timeZone:config.time_zone,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(row.at));assert.match(local,/Sat/);assert.match(local,/19:00/);}
      const scheduled=plan.data.find(row=>row.body==='Upcoming activity');
      const source=(await db.query('SELECT activity_datetime AT TIME ZONE $1 AS at FROM activity_plans WHERE id=900001',[config.time_zone])).rows[0];
      assert.equal(new Date(source.at).getTime()-new Date(scheduled.at).getTime(),7*86400000);
      assert.ok(!(await request('/api/notifications/plan',{id:2})).data.some(row=>row.key.startsWith('activity:')||row.key.startsWith('meeting:')));
      assert.ok(mine.data.some(item=>item.message==='Upcoming activity'));
      assert.ok(mine.data.some(item=>item.message==='Invited council'));
      assert.ok(!mine.data.some(item=>['Private council','Cancelled council','Outside window'].includes(item.message)));
      const restricted=(await request('/api/notifications',{id:2})).data;
      assert.ok(!restricted.some(item=>item.id.startsWith('activity:')||item.id.startsWith('meeting:')));
      const item=mine.data.find(item=>item.message==='Upcoming activity');
      assert.equal(item.read,false);
      assert.equal((await request('/api/notifications/read',{id:42,method:'POST',body:{ids:[item.id]}})).status,200);
      assert.equal((await request('/api/notifications',{id:42})).data.find(row=>row.id===item.id).read,true);
      assert.ok(!(await request('/api/notifications/plan',{id:42})).data.some(row=>row.key===item.id));
      assert.equal((await request('/api/notifications',{id:43})).data.find(row=>row.id===item.id).read,false);
      const updated=await request('/api/notifications/settings',{method:'PUT',body:{...config,activity_days:1,attendance_time:'18:30'}});
      assert.equal(updated.status,200);assert.equal(updated.data.attendance_time,'18:30:00');
      assert.ok(!(await request('/api/notifications',{id:42})).data.some(row=>row.id===item.id));
    } finally {
      await request('/api/notifications/settings',{method:'PUT',body:{...config,attendance_time:'19:00'}});
      await db.exec("DELETE FROM notification_reads;DELETE FROM meetings WHERE id>=900001;DELETE FROM activity_plans WHERE id>=900001;");
    }
});

test("leader permissions are explicit and changes invalidate the previous JWT", async () => {
    const route = "/api/users";
    const body = { name: "Permission Leader", email: "permissions@test.invalid", role: "teacher", password: "test-password" };
    await db.exec("SELECT setval(pg_get_serial_sequence('users','id'), (SELECT max(id) FROM users)); SELECT setval(pg_get_serial_sequence('students','id'), (SELECT max(id) FROM students));");
    const registration = await request(route + "/register", { id: null, method: "POST", body: { ...body, permissions: ["agendas"] } });
    assert.equal(registration.status, 201);
    assert.equal(registration.data.user.role, "student");
    assert.deepEqual(registration.data.user.permissions, []);
    await db.query("DELETE FROM students WHERE user_id=$1", [registration.data.user.id]);
    await db.query("DELETE FROM users WHERE id=$1", [registration.data.user.id]);
    assert.equal((await request(route + "/1", { method: "PUT", body: { ...body, permissions: [] } })).status, 409);
    assert.equal((await request(route + "/2", { method: "PUT", body: { ...body, permissions: ["unknown"] } })).status, 400);
    const oldToken = token(2);
    const existing = await request(route + "/me", { id: 2 });
    const changed = await request(route + "/2", { method: "PUT", body: { ...existing.data, permissions: ["agendas"] } });
    assert.equal(changed.status, 200);
    assert.deepEqual(changed.data.permissions, ["agendas"]);
    assert.equal((await request("/api/agendas", { id: 2, auth: oldToken })).status, 401);
    const updatedToken = token(2, { tokenVersion: 3, permissions: ["actividades"] });
    assert.equal((await request("/api/agendas", { id: 2, auth: updatedToken })).status, 200);
    assert.equal((await request("/api/activities", { id: 2, auth: updatedToken })).status, 403);
    await db.query("UPDATE users SET permissions=$1::text[] WHERE id=2", [existing.data.permissions]);
    await db.query("UPDATE users SET token_version=2 WHERE id=2");
});
test("activity colors persist and legacy updates retain the assigned color", async () => {
    const route = "/api/activities";
    const body = { activity_name: "Actividad", activity_datetime: "2026-12-06T17:30" };
    assert.equal((await request(route, { method: "POST", body: { ...body, color: "invalid" } })).status, 400);
    const created = await request(route, { method: "POST", body: { ...body, color: "#12845a" } });
    assert.equal(created.status, 201);
    const item = route + "/" + created.data.id;
    const updated = await request(item, { method: "PUT", body });
    assert.equal(updated.data.color, "#12845a");
    assert.equal((await request(route)).data.find(activity => activity.id === created.data.id).color, "#12845a");
    assert.equal((await request(item, { method: "DELETE" })).status, 200);
});
test("baptism agendas persist participant assignments and enforce administrator writes", async () => {
    const route = "/api/agendas";
    const body = {
        scheduled_at: "2026-12-06T17:30", friend: "  Amigo de prueba  ", opening_hymn: "Primer himno",
        opening_prayer_id: 2, baptism_talk_id: 3, baptism_id: 1, witness_one_id: 2,
        witness_two_id: 42, holy_ghost_talk_id: 43, confirmation_id: 3,
        closing_hymn: "Segundo himno", closing_prayer_id: 42,
    };
    assert.equal((await request(route, { id: null })).status, 401);
    assert.equal((await request(route, { id: 2, method: "POST", body })).status, 403);
    assert.equal((await request(route, { method: "POST", body: { ...body, scheduled_at: "2026-02-30T17:30" } })).status, 400);
    assert.equal((await request(route, { method: "POST", body: { ...body, witness_one_id: 9000 } })).status, 400);
    const members = await request(route + "/members");
    assert.deepEqual(members.data.find(member => member.id === 42), { id: 42, name: "Member 42" });
    const created = await request(route, { method: "POST", body });
    assert.equal(created.status, 201);
    assert.equal(created.data.friend, "Amigo de prueba");
    assert.equal(created.data.scheduled_at, body.scheduled_at);
    assert.equal(created.data.member_names[1], "Member 1");
    const list = await request(route, { id: 42 });
    assert.equal(list.data[0].holy_ghost_talk_id, 43);
    const item = route + "/" + created.data.id;
    assert.equal((await request(item, { id: 42, method: "DELETE" })).status, 403);
    const updated = await request(item, { method: "PUT", body: { ...body, confirmation_id: null } });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.confirmation_id, null);
    assert.equal((await request(item, { method: "DELETE" })).status, 200);
    assert.equal((await request(route)).data.length, 0);
});
test("student identity and course access isolate enrollments, topics, attendance and grades", async () => {
    assert.equal((await request('/api/enrollments', { id: 42 })).data[0].student_id, 7);
    for (const id of [2, 42]) {
        const topics = await request('/api/topics', { id }); assert.equal(topics.status, 200); assert.deepEqual(topics.data.map(row => row.id), [1]);
        assert.deepEqual((await request('/api/courses/2/topics', { id })).data, []);
        for (const route of ['attendance', 'grades']) {
            const result = await request('/api/' + route, { id }); assert.equal(result.status, 200); assert.ok(result.data.items.every(row => row.student_id === 7));
        }
    }
    const forbidden = await request('/api/grades', { id: 2, method: 'POST', body: { student_id: 8, course_id: 2, grade: 50, grade_type: 'examen' } }); assert.equal(forbidden.status, 403);
});
test("teachers can edit and delete attendance only for assigned courses", async () => {
    const inserted = await db.query(
        "INSERT INTO attendance(student_id, course_id, date, status, topic_id) VALUES (7,1,'2026-01-10','Present',1) RETURNING id"
    );
    const route = "/api/attendance/" + inserted.rows[0].id;
    const body = { date: "2026-01-10", status: "Absent", topic_id: 1 };
    assert.equal((await request(route, { id: 3, method: "PUT", body })).status, 404);
    assert.equal((await request(route, { id: 3, method: "DELETE" })).status, 404);
    assert.equal((await request(route, { id: 42, method: "DELETE" })).status, 403);
    assert.equal((await request(route, { id: 2, method: "PUT", body: { ...body, topic_id: 2 } })).status, 404);
    const updated = await request(route, { id: 2, method: "PUT", body });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.status, "Absent");
    assert.equal((await request(route, { id: 2, method: "DELETE" })).status, 200);
});
test("pagination, numeric sorting, filtering and reports run as real SQL", async () => {
    for (const route of ['attendance', 'grades', 'temple-amortizations']) {
        const first = await request('/api/' + route + '?limit=1'); assert.equal(first.status, 200, route); assert.equal(first.data.items.length, 1); assert.ok(first.data.total > 1);
        const next = await request('/api/' + route + '?limit=1&page=2'); assert.equal(next.status, 200); assert.notEqual(first.data.items[0].id, next.data.items[0].id);
    }
    for (const sort of ['user_name', 'trip_date', 'adelanto', 'abonos', 'pagado', 'saldo', '__proto__', 'constructor']) {
        const result = await request('/api/trip-reservations?limit=1&sort=' + sort); assert.equal(result.status, 200, sort); assert.equal(result.data.items.length, 1); assert.equal(result.data.total, 2);
    }
    const own = await request('/api/attendance?student_id=7&search=Assigned'); assert.equal(own.data.total, 3);
    assert.equal((await request('/api/attendance/report?student_id=7')).data.length, 3);
    assert.equal((await request('/api/grades/report', { id: 42 })).data.length, 1);
    const payments = await request('/api/temple-amortizations/report'); assert.equal(payments.status, 200); assert.equal(payments.data.items.length, 3);
});
test("grouped reservations filter fully paid members separately from members with balance", async () => {
    await db.query("UPDATE temple_attendance SET pending_payment=0,advance_payment=100 WHERE id=11");
    try {
        const paid = await request('/api/trip-reservations/grouped?payment_status=paid');
        const balance = await request('/api/trip-reservations/grouped?payment_status=balance');
        assert.equal(paid.status, 200); assert.deepEqual(paid.data.items.map((row) => row.user_id), [43]);
        assert.equal(balance.status, 200); assert.deepEqual(balance.data.items.map((row) => row.user_id), [42]);
        assert.equal((await request('/api/trip-reservations/grouped?payment_status=unknown')).status, 400);
    } finally {
        await db.query("UPDATE temple_attendance SET pending_payment=100,advance_payment=0 WHERE id=11");
    }
});
test("member filters include historical trips while unfiltered lists stay scoped to upcoming trips", async () => {
    await db.query("UPDATE temple_trips SET trip_date='2020-12-01',status='finalizado' WHERE id=1");
    try {
        const reservations = await request('/api/trip-reservations/grouped?user_id=42');
        const payments = await request('/api/temple-amortizations/grouped?member_id=42');
        const upcomingReservations = await request('/api/trip-reservations/grouped');
        const upcomingPayments = await request('/api/temple-amortizations/grouped');
        assert.equal(reservations.status, 200); assert.equal(reservations.data.total, 1);
        assert.equal(reservations.data.items[0].trip_date, "2020-12-01");
        assert.equal(payments.status, 200); assert.equal(payments.data.total, 1);
        assert.equal(payments.data.items[0].user_id, 42);
        assert.equal(upcomingReservations.status, 200); assert.equal(upcomingReservations.data.total, 0);
        assert.equal(upcomingPayments.status, 200); assert.equal(upcomingPayments.data.total, 0);
    } finally {
        await db.query("UPDATE temple_trips SET trip_date='2999-12-01',status='programado' WHERE id=1");
    }
});
test("reservation page plan restricts installment aggregation to the requested page", async () => {
    await request('/api/trip-reservations?limit=1');
    const [sql, params] = sqlCalls.findLast(([sql]) => sql.includes('page_rows AS'));
    const explained = await db.query('EXPLAIN (ANALYZE,FORMAT JSON) ' + sql, params);
    const plan = explained.rows[0]['QUERY PLAN']; assert.ok(plan[0]['Execution Time'] >= 0);
    assert.ok(!sql.includes('GROUP BY attendance_id')); assert.ok(sql.includes('attendance_id=page_rows.id'));
    console.log('Isolated reservation page EXPLAIN execution: ' + plan[0]['Execution Time'] + ' ms');
});
test("debt includes unpaid reservations once and is independent of number/type of installments", async () => {
    const all = await request('/api/temple-amortizations?limit=1'); assert.equal(all.status, 200); assert.equal(all.data.summary.totalAdeudado, 150); assert.equal(all.data.summary.totalPagado, 50); assert.equal(all.data.items[0].attendance_id, 10);
    const own = await request('/api/temple-amortizations?member_id=42'); assert.equal(own.data.summary.totalAdeudado, 50);
    const memberTripRecords = await request('/api/temple-amortizations/member/42/trip/1/records');
    assert.equal(memberTripRecords.status, 200, JSON.stringify(memberTripRecords.data));
    assert.equal(memberTripRecords.data.length, 3);
    assert.equal(Number(memberTripRecords.data.find((payment) => payment.is_advance).payment_amount), 20);
    assert.equal(memberTripRecords.data[0].trip_date, "2999-12-01");
    const transfer = await request('/api/temple-amortizations?member_id=42&payment_type=transferencia'); assert.equal(transfer.status, 200); assert.equal(transfer.data.total, 1); assert.equal(transfer.data.summary.totalAdeudado, 50); assert.equal(transfer.data.summary.totalPagado, 10);
});
test("attendance rate uses recorded present and absent rows, not topics", async () => {
    for (const id of [2, 42]) { const result = await request('/api/dashboard-stats', { id }); assert.equal(result.status, 200); assert.equal(result.data.attendanceRate, '67%'); }
});
test("paid trip, temple and reservation deletion preserve all financial records", async () => {
    for (const route of ['/api/temple-trips/1', '/api/temples/1', '/api/trip-reservations/10']) assert.equal((await request(route, { method: 'DELETE' })).status, route.includes('trip-reservations') ? 400 : 409);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM temple_amortizations')).rows[0].count, 2);
});
test("trip and temple without financial history can still be deleted successfully", async () => {
    await db.exec("INSERT INTO temples(id,name,status) VALUES(1000,'Free A','operating'),(1001,'Free B','operating'); INSERT INTO temple_trips(id,temple_id,trip_date,status,cost) VALUES(1000,1000,'2999-01-01','programado',0),(1001,1001,'2999-01-01','programado',0); INSERT INTO temple_attendance(id,user_id,trip_id,register_date,advance_payment,pending_payment) VALUES(1000,42,1000,'2026-01-01',0,0)");
    assert.equal((await request('/api/temple-trips/1000', { method: 'DELETE' })).status, 200);
    assert.equal((await request('/api/temples/1001', { method: 'DELETE' })).status, 200);
    assert.equal((await request('/api/temples/1000', { method: 'DELETE' })).status, 200);
    assert.equal((await db.query('SELECT id FROM temple_trips WHERE id IN (1000,1001)')).rowCount, 0);
});
test("payment creation and reversal reconcile balances and leave an immutable event record", async () => {
    const created = await request('/api/temple-amortizations', { method: 'POST', body: { attendance_id: 11, payment_amount: 20, payment_date: '2026-01-03', payment_type: 'efectivo' } }); assert.equal(created.status, 201); const paymentId = created.data.amortization.id;
    assert.equal(Number((await db.query('SELECT pending_payment FROM temple_attendance WHERE id=11')).rows[0].pending_payment), 80);
    const deleted = await request('/api/temple-amortizations/' + paymentId, { method: 'DELETE' }); assert.equal(deleted.status, 200);
    assert.equal(Number((await db.query('SELECT pending_payment FROM temple_attendance WHERE id=11')).rows[0].pending_payment), 100);
    assert.equal((await request('/api/trip-reservations/11', { method: 'DELETE' })).status, 400);
    const events = await request('/api/temple-amortizations/events'); assert.equal(events.status, 200); const reversal = events.data.items.find(event => event.event_type === 'payment_reversed' && event.details.id === paymentId);
    assert.equal(reversal?.reservation_member_name, 'Member 43');
    assert.equal(reversal?.actor_name, 'Member 1');
});
test("reservation editing reconciles the initial payment without double-counting installments", async () => {
    const response = await request('/api/trip-reservations/10', { method: 'PUT', body: { user_id: 42, trip_id: 1, register_date: '2026-01-01', initial_payment: 20 } }); assert.equal(response.status, 200); assert.equal(Number(response.data.advance_payment), 50); assert.equal(Number(response.data.pending_payment), 50);
});
test("initial-payment corrections retain a financial trace and block deletion after zeroing", async () => {
    await db.exec("INSERT INTO temple_attendance(id,user_id,trip_id,register_date,advance_payment,pending_payment) VALUES(12,1,1,'2026-01-01',5,95)");
    const edited = await request('/api/trip-reservations/12', { method: 'PUT', body: { user_id: 1, trip_id: 1, register_date: '2026-01-01', initial_payment: 0 } }); assert.equal(edited.status, 200);
    assert.equal((await request('/api/trip-reservations/12', { method: 'DELETE' })).status, 400);
    const events = await db.query("SELECT details FROM financial_events WHERE reservation_id=12"); assert.equal(Number(events.rows[0].details.before.advance_payment), 5);
});
test("missing meetings return 404 without inserting or deleting attendees", async () => {
    const response = await request('/api/meetings/99999', { method: 'PUT', body: { title: 'Missing', meeting_date: '2026-01-01', start_time: '10:00', topics: 'Topic', attendees: [] } }); assert.equal(response.status, 404);
    assert.equal((await request('/api/meetings/99999', { method: 'DELETE' })).status, 404);
});
test("compressed bodies are rejected before decompression and server stays healthy", async () => {
    const response = await request('/api/users/login', { id: null, method: 'POST', body: 'not-a-valid-gzip', headers: { 'Content-Encoding': 'gzip', 'Content-Type': 'application/json' } }); assert.equal(response.status, 415); assert.equal((await request('/health', { id: null })).status, 200);
});
test("failed login limits apply per account and do not block another account on the same IP", async () => {
    for (let i = 0; i < 10; i++)assert.equal((await request('/api/users/login', { id: null, method: 'POST', body: { email: 'blocked@test.invalid', password: 'wrong' } })).status, 401);
    assert.equal((await request('/api/users/login', { id: null, method: 'POST', body: { email: 'blocked@test.invalid', password: 'wrong' } })).status, 429);
    assert.equal((await request('/api/users/login', { id: null, method: 'POST', body: { email: 'another@test.invalid', password: 'wrong' } })).status, 401);
});
test("archive keeps financial history, hides entities from active catalogs and rejects new reservations", async () => {
    assert.equal((await request('/api/temples/1/archive', { method: 'PATCH' })).status, 200);
    assert.equal((await request('/api/temples')).data.length, 0); assert.equal((await request('/api/temple-trips')).data.length, 0);
    assert.equal((await request('/api/temple-trips?include_archived=true')).data.length, 1);
    assert.equal((await request('/api/trip-reservations', { method: 'POST', body: { user_id: 1, trip_id: 1, register_date: '2026-01-01', initial_payment: 0 } })).status, 400);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM temple_amortizations')).rows[0].count, 2);
});
test("member directory scopes personal data and academic summaries by authenticated role", async () => {
    const all = await request('/api/users/members?limit=2'); assert.equal(all.status, 200); assert.equal(all.data.items.length, 2); assert.equal(all.data.total, 5);
    const teacher = await request('/api/users/members', { id: 2 }); assert.deepEqual(teacher.data.items.map(x => x.id), [42]); assert.equal(teacher.data.items[0].document, null);
    const own = await request('/api/users/members', { id: 42 }); assert.deepEqual(own.data.items.map(x => x.id), [42]);
    assert.equal((await request('/api/users/43/academic', { id: 2 })).status, 404);
    assert.equal((await request('/api/users/42/academic', { id: 43 })).status, 404);
    const details = await request('/api/users/42/academic', { id: 2 }); assert.equal(details.status, 200); assert.equal(details.data.member.student_id, 7); assert.equal(details.data.summary.courses, 1); assert.equal(details.data.summary.present, 2); assert.equal(details.data.summary.absent, 1); assert.equal(Number(details.data.summary.average_grade), 80);
    assert.equal((await request('/api/users/organizations', { id: 2 })).status, 403);
    assert.equal((await request('/api/users/members?profile=invalid')).status, 400);
    assert.equal((await request('/api/users', { id: 2, method: 'POST', body: {} })).status, 403);
});

test("unified member writes preserve dual profiles, dates, history and session validity", async () => {
    await db.exec("SELECT setval(pg_get_serial_sequence('users','id'),43);SELECT setval(pg_get_serial_sequence('students','id'),8);SELECT setval(pg_get_serial_sequence('teachers','id'),6)");
    const input = { name: 'Dual member', email: 'dual@test.invalid', role: 'admin', password: 'test-password', include_student_profile: true, grade: 'Organization A', student_enrollment_date: '2020-02-29', document: '9223372036854775807' };
    const created = await request('/api/users', { method: 'POST', body: input }); assert.equal(created.status, 201, JSON.stringify(created.data)); const member = created.data.user; assert.ok(member.student_id); assert.equal(member.document, input.document);
    const updated = await request('/api/users/' + member.id, { method: 'PUT', body: { name: input.name, email: input.email, role: 'admin' } }); assert.equal(updated.status, 200); assert.equal(updated.data.grade, input.grade); assert.match(updated.data.student_enrollment_date, /2020-02-29/);
    assert.equal((await db.query('SELECT auth_version FROM users WHERE id=$1', [member.id])).rows[0].auth_version, 0);
    const filtered = await request('/api/users/members?profile=student&role=admin'); assert.deepEqual(filtered.data.items.map(x => x.id), [member.id]);
    const unchanged = await request('/api/users/42', { method: 'PUT', body: { name: 'Student renamed', email: 'user42@test.invalid', role: 'student', grade: 'Updated organization', student_enrollment_date: '2021-06-15' } }); assert.equal(unchanged.status, 200, JSON.stringify(unchanged.data)); assert.equal(unchanged.data.student_id, 7); assert.equal((await request('/api/users/me', { id: 42 })).status, 200);
    assert.equal((await request('/api/users/42', { method: 'DELETE' })).status, 409);
    assert.equal((await request('/api/users/2', { method: 'DELETE' })).status, 409);
    assert.equal((await request('/api/users/1', { method: 'DELETE' })).status, 409);
    await db.query('INSERT INTO enrollments(student_id,course_id) VALUES($1,1)', [member.student_id]);
    assert.equal((await request('/api/users/' + member.id + '/student-profile', { method: 'DELETE' })).status, 409);
    await db.query('DELETE FROM enrollments WHERE student_id=$1', [member.student_id]);
    assert.equal((await request('/api/users/' + member.id + '/student-profile', { method: 'DELETE' })).status, 200);
    assert.equal((await db.query('SELECT id FROM users WHERE id=$1', [member.id])).rowCount, 1);
    assert.equal((await request('/api/users/' + member.id, { method: 'DELETE' })).status, 200);
    assert.equal((await db.query('SELECT id FROM users WHERE id=$1', [member.id])).rowCount, 0);
});

test("member validation and conflicts roll back without leaving orphan profiles", async () => {
    const input = { name: 'New teacher', email: 'newteacher@test.invalid', role: 'teacher', password: 'test-password', specialty: 'Math' };
    for (const change of [{ document: '9223372036854775808' }, { student_enrollment_date: '2026-02-30' }, { grade: 'a'.repeat(21) }, { password: 123 }, { include_student_profile: 'true' }]) assert.equal((await request('/api/users', { method: 'POST', body: { ...input, ...change } })).status, 400);
    const created = await request('/api/users', { method: 'POST', body: input }); assert.equal(created.status, 201); assert.ok(created.data.user.teacher_id); assert.equal(created.data.user.student_id, null);
    assert.equal((await request('/api/users', { method: 'POST', body: input })).status, 409);
    assert.equal((await db.query('SELECT COUNT(*)::int n FROM users WHERE email=$1', [input.email])).rows[0].n, 1);
    assert.equal((await request('/api/users/' + created.data.user.id, { method: 'DELETE' })).status, 200);
    assert.equal((await request('/api/users/999999', { method: 'PUT', body: { ...input, password: '' } })).status, 404);
});

test("trip-specific statistics never include another trip's reservations or payments",async()=>{
 const beforeReservations=(await request('/api/trip-reservations?trip_id=1&limit=1')).data;
 const beforePayments=(await request('/api/temple-amortizations?trip_id=1&limit=1')).data;
 await db.exec("INSERT INTO temple_trips(id,temple_id,trip_date,status,cost) VALUES(1002,1,'2999-02-01','programado',1000);INSERT INTO temple_attendance(id,user_id,trip_id,register_date,advance_payment,pending_payment) VALUES(1002,43,1002,'2026-01-01',100,900);INSERT INTO temple_amortizations(id,attendance_id,payment_amount,payment_date,payment_type) VALUES(1002,1002,60,'2026-01-01','efectivo')");
 try{
  const reservations=(await request('/api/trip-reservations?trip_id=1002&limit=1')).data;
  assert.equal(reservations.total,1);assert.equal(reservations.summary.totalPaid,100);assert.equal(reservations.summary.totalPending,900);
  const payments=(await request('/api/temple-amortizations?trip_id=1002&limit=1')).data;
  assert.equal(payments.total,2);assert.equal(Number(payments.summary.totalPagado),100);assert.equal(Number(payments.summary.totalAdeudado),900);assert.equal(Number(payments.summary.totalSaldados),0);
  assert.deepEqual((await request('/api/trip-reservations?trip_id=1&limit=1')).data.summary,beforeReservations.summary);
  assert.deepEqual((await request('/api/temple-amortizations?trip_id=1&limit=1')).data.summary,beforePayments.summary);
 }finally{await db.exec('DELETE FROM temple_amortizations WHERE id=1002;DELETE FROM temple_attendance WHERE id=1002;DELETE FROM temple_trips WHERE id=1002');}
});

test("logout increments persisted version and invalidates copies of every previous token", async () => {
    const old = token(1); assert.equal((await request('/api/logout', { method: 'POST', auth: old })).status, 200);
    assert.equal((await request('/api/users/me', { auth: old })).status, 401);
    assert.equal((await db.query('SELECT token_version FROM users WHERE id=1')).rows[0].token_version, 2);
});
