import { readPage, pageOptions, addFilters, addSearch } from "../utils/pagination";
import { courseAccess } from "../utils/courseAccess";
import { Response } from "express";
import { asyncRouter } from "../middleware/asyncRouter";
import { pool } from "../models/db";
import { verifyToken, canTeach, AuthRequest, requireModuleAccess } from "../middleware/auth";
import { positiveId, InputError } from "../utils/validation";
const router = asyncRouter();
function gradesQuery(req:AuthRequest, includeFilters = true){
  const params:any[]=[req.user!.role,req.user!.id];
  const where=[courseAccess("c", "$1", "$2"), "($1 <> 'student' OR s.user_id=$2)"];
  if(includeFilters){
    where.push(...addFilters(req,params,{student_id:"g.student_id",course_id:"g.course_id"}),...addSearch(req,params,["u.name","c.title"]));
    if(req.query.grade_type){params.push(String(req.query.grade_type));where.push(`g.grade_type=$${params.length}`);}
  }
  return {params,select:`SELECT g.*,u.name AS student_name,c.title AS course_title FROM grades g JOIN students s ON s.id=g.student_id JOIN users u ON u.id=s.user_id JOIN courses c ON c.id=g.course_id WHERE ${where.join(" AND ")}`};
}
router.get("/report",verifyToken, requireModuleAccess("calificaciones"),async(req:AuthRequest,res:Response)=>{
  const {select,params}=gradesQuery(req);res.json((await pool.query(select+" ORDER BY g.created_at DESC,g.id DESC",params)).rows);
});
router.get("/",verifyToken, requireModuleAccess("calificaciones"),async(req:AuthRequest,res:Response)=>{
  const {select,params}=gradesQuery(req);
  res.json(await readPage(req,select,params,{student_name:"student_name",course_title:"course_title",grade:"grade",grade_type:"grade_type",created_at:"created_at"},"created_at",
    "jsonb_build_object('averageGrade',AVG(grade),'distinctCourses',COUNT(DISTINCT course_id),'distinctStudents',COUNT(DISTINCT student_id))"));
});

router.get("/student/:studentId/records", verifyToken, requireModuleAccess("calificaciones"), async (req: AuthRequest, res: Response) => {
  const studentId = positiveId(req.params.studentId);
  const { params, select } = gradesQuery(req, false);
  params.push(studentId);
  const result = await pool.query(`${select} AND g.student_id=$${params.length} ORDER BY g.created_at DESC,g.id DESC`, params);
  res.json(result.rows);
});

router.get("/grouped", verifyToken, requireModuleAccess("calificaciones"), async (req: AuthRequest, res: Response) => {
  const matched = gradesQuery(req, true);
  const allGrades = gradesQuery(req, false);
  const { page, limit, order, direction } = pageOptions(req, {
    student_name: "student_name", course_count: "course_count", gpa: "gpa", latest_grade_at: "latest_grade_at",
  }, "student_name");
  const query = `WITH matched AS NOT MATERIALIZED (${matched.select}),
      eligible AS (SELECT DISTINCT student_id FROM matched),
      all_grades AS NOT MATERIALIZED (${allGrades.select}),
      grouped AS (
        SELECT g.student_id, MAX(g.student_name) AS student_name,
          COUNT(DISTINCT g.course_id)::int AS course_count,
          AVG(g.grade)::numeric AS gpa,
          MAX(g.created_at) AS latest_grade_at,
          MAX(g.id)::int AS id
        FROM all_grades g JOIN eligible e ON e.student_id=g.student_id
        GROUP BY g.student_id
      ),
      page_rows AS (SELECT * FROM grouped ORDER BY ${order} ${direction}, student_id DESC LIMIT $${matched.params.length + 1} OFFSET $${matched.params.length + 2})
    SELECT COALESCE((SELECT json_agg(row_to_json(page_rows)) FROM page_rows),'[]'::json) AS items,
      (SELECT COUNT(*)::int FROM grouped) AS total,
      (SELECT jsonb_build_object('averageGrade',AVG(grade),'distinctCourses',COUNT(DISTINCT course_id),
        'distinctStudents',COUNT(DISTINCT student_id),'totalGrades',COUNT(*)) FROM matched) AS summary`;
  const result = await pool.query(query, [...matched.params, limit, (page - 1) * limit]);
  res.json({ ...result.rows[0], page, limit });
});

function gradeInput(body: any) {
  const student = positiveId(body.student_id), course = positiveId(body.course_id);
  const grade = Number(body.grade);
  if (body.grade === "" || body.grade == null || !Number.isFinite(grade) || grade < 0 || grade > 100 || !["examen", "Lectura", "participacion"].includes(body.grade_type)) throw new InputError("Calificación inválida (0–100) o tipo no permitido");
  return [student, course, grade, body.grade_type];
}
router.post("/", verifyToken, requireModuleAccess("calificaciones"), canTeach, async (req: AuthRequest, res: Response) => {
  const values = gradeInput(req.body);
  const result = await pool.query(`INSERT INTO grades (student_id,course_id,grade,grade_type)
    SELECT $1,$2,$3,$4 WHERE EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id
      WHERE e.student_id=$1 AND e.course_id=$2 AND ($5='admin' OR c.teacher_id IN (SELECT id FROM teachers WHERE user_id=$6))) RETURNING *`, [...values, req.user!.role, req.user!.id]);
  if (!result.rowCount) return res.status(403).json({ message: "Sin permiso o estudiante no matriculado" });
  res.status(201).json(result.rows[0]);
});
router.put("/:id", verifyToken, requireModuleAccess("calificaciones"), canTeach, async (req: AuthRequest, res: Response) => {
  const values = gradeInput(req.body);
  const result = await pool.query(`UPDATE grades g SET student_id=$1,course_id=$2,grade=$3,grade_type=$4 WHERE g.id=$7
    AND EXISTS (SELECT 1 FROM courses old WHERE old.id=g.course_id AND ($5='admin' OR old.teacher_id IN (SELECT id FROM teachers WHERE user_id=$6)))
    AND EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=$1 AND e.course_id=$2
      AND ($5='admin' OR c.teacher_id IN (SELECT id FROM teachers WHERE user_id=$6))) RETURNING *`, [...values, req.user!.role, req.user!.id, positiveId(req.params.id)]);
  if (!result.rowCount) return res.status(403).json({ message: "Sin permiso, registro inexistente o estudiante no matriculado" });
  res.json(result.rows[0]);
});
router.delete("/:id", verifyToken, requireModuleAccess("calificaciones"), canTeach, async (req: AuthRequest, res: Response) => {
  const result = await pool.query(`DELETE FROM grades g USING courses c WHERE g.course_id=c.id AND g.id=$1
    AND ($2='admin' OR c.teacher_id IN (SELECT id FROM teachers WHERE user_id=$3)) RETURNING g.id`, [positiveId(req.params.id), req.user!.role, req.user!.id]);
  if (!result.rowCount) return res.status(403).json({ message: "Sin permiso o registro inexistente" });
  res.json({ message: "Calificación eliminada" });
});
export default router;
