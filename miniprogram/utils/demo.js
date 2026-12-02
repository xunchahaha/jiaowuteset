/**
 * 内置测试账号（账号、密码都是 123456）：不连教务，所有接口返回本地生成的数据。
 *
 * app.js 启动时 install(api)：把 api 模块导出的函数包一层，测试账号的请求直接走这里，
 * 其它账号原样转发。数据按「今天」推算：学期首尾相接，任何时候打开都落在某个学期里，
 * 课表每周都有课；考试按今天前后排，有已考也有待考；成绩是之前几个学期的。
 * 测试账号不展示学习助手（首页入口、登录页「更多服务」都隐藏）。
 */

const DEMO_USERNAME = '123456';
const DEMO_PASSWORD = '123456';
const DEMO_TOKEN = 'demo-token-123456';
const DEMO_SECRET = 'demo-secret-123456';
// 这台手机最近一次登录的是测试账号：登录页也不显示学习助手
const DEMO_DEVICE_KEY = 'demoDevice';

const DAY_MS = 24 * 3600 * 1000;

const UNIT_TIMES = [
  null,
  ['08:30', '09:15'], ['09:20', '10:05'], ['10:20', '11:05'], ['11:10', '11:55'],
  ['14:00', '14:45'], ['14:50', '15:35'], ['15:50', '16:35'], ['16:40', '17:25'],
  ['18:20', '19:05'], ['19:10', '19:55'], ['20:00', '20:45'], ['20:50', '21:35']
];
const WEEKDAY_NAMES = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

const PROFILE = {
  name: '陈思远',
  gender: '男',
  birthday: '2005-10-16',
  depart: '信息工程学院',
  major: '软件工程',
  campus: '本校区'
};

const BUILDINGS = [
  { letter: 'A', name: '公共教学楼(A座)' },
  { letter: 'B', name: '公共教学楼(B座)' },
  { letter: 'C', name: '综合楼(C座)' },
  { letter: 'F', name: '实验楼(F座)' }
];

// 每个学期的课：[课程代码, 课程名, 学分, 考核方式, 任课教师, 课程组]；课程组为空 = 公选课（不在培养方案里）
const TERM_COURSES = [
  [
    ['GE1001', '思想道德与法治', 3, '考试', '吴丽华', '通识必修'],
    ['GE1003', '大学英语Ⅰ', 3, '考试', '周敏', '通识必修'],
    ['MA1001', '高等数学Ⅰ', 5, '考试', '郑国强', '学科基础'],
    ['SE1001', '程序设计基础（C语言）', 4, '考试', '许文博', '学科基础'],
    ['SE1002', '软件工程专业导论', 1, '考查', '王立新', '专业核心'],
    ['PE1001', '大学体育Ⅰ', 1, '考查', '马超', '通识必修'],
    ['GE1005', '军事理论', 2, '考查', '杨建军', '通识必修']
  ],
  [
    ['GE1002', '中国近现代史纲要', 3, '考试', '吴丽华', '通识必修'],
    ['GE1004', '大学英语Ⅱ', 3, '考试', '周敏', '通识必修'],
    ['MA1002', '高等数学Ⅱ', 5, '考试', '郑国强', '学科基础'],
    ['MA1003', '线性代数', 3, '考试', '冯雪', '学科基础'],
    ['SE1003', '面向对象程序设计（Java）', 4, '考试', '许文博', '学科基础'],
    ['PE1002', '大学体育Ⅱ', 1, '考查', '马超', '通识必修'],
    ['EL2001', '音乐鉴赏', 2, '考查', '林可欣', '']
  ],
  [
    ['GE2001', '马克思主义基本原理', 3, '考试', '刘振华', '通识必修'],
    ['MA2001', '离散数学', 3, '考试', '冯雪', '学科基础'],
    ['MA2002', '概率论与数理统计', 3, '考试', '何静', '学科基础'],
    ['SE2001', '数据结构', 4, '考试', '孙伟', '专业核心'],
    ['SE2002', '计算机组成原理', 3, '考试', '赵明', '学科基础'],
    ['SE2003', 'Python程序设计', 2, '考查', '周晓燕', '专业选修'],
    ['PE2001', '大学体育Ⅲ', 1, '考查', '马超', '通识必修']
  ],
  [
    ['GE2002', '毛泽东思想和中国特色社会主义理论体系概论', 3, '考试', '刘振华', '通识必修'],
    ['SE2004', '算法设计与分析', 3, '考试', '孙伟', '专业核心'],
    ['SE2005', '数据库原理与应用', 3.5, '考试', '李静', '专业核心'],
    ['SE2006', '软件需求工程', 2.5, '考试', '王立新', '专业核心'],
    ['SE2007', 'Web前端开发', 2.5, '考查', '周晓燕', '专业选修'],
    ['SE2008', '数据库课程设计', 1, '考查', '李静', '实践环节'],
    ['PE2002', '大学体育Ⅳ', 1, '考查', '马超', '通识必修']
  ],
  [
    ['SE3001', '操作系统', 3, '考试', '孙伟', '专业核心'],
    ['SE3002', '计算机网络', 3, '考试', '赵明', '专业核心'],
    ['SE3003', '软件设计与体系结构', 3, '考试', '王立新', '专业核心'],
    ['SE3004', 'Java EE企业级开发', 3, '考查', '许文博', '专业选修'],
    ['SE3005', '软件测试技术', 2, '考试', '刘洋', '专业核心'],
    ['SE3006', '移动应用开发实践', 1.5, '考查', '周晓燕', '实践环节'],
    ['GE3001', '形势与政策', 0.5, '考查', '陈红', '通识必修'],
    ['EL3001', '中国传统文化概论', 2, '考查', '林可欣', '']
  ],
  [
    ['SE3007', '软件项目管理', 2.5, '考试', '王立新', '专业核心'],
    ['SE3008', '人工智能导论', 2.5, '考试', '何静', '专业选修'],
    ['SE3009', '编译原理', 3, '考试', '孙伟', '专业选修'],
    ['SE3010', '云计算与大数据技术', 2.5, '考查', '赵明', '专业选修'],
    ['SE3011', '软件工程综合实训', 2, '考查', '刘洋', '实践环节'],
    ['GE3003', '习近平新时代中国特色社会主义思想概论', 3, '考试', '刘振华', '通识必修'],
    ['SE3012', '机器学习基础', 2.5, '考查', '何静', '专业选修'],
    ['GE3002', '大学生职业发展与就业指导', 1, '考查', '陈红', '通识必修']
  ],
  [
    ['SE4001', '软件质量保证', 2, '考试', '刘洋', '专业选修'],
    ['SE4002', '信息安全基础', 2.5, '考试', '赵明', '专业选修'],
    ['SE4003', '专业实习', 4, '考查', '王立新', '实践环节']
  ],
  [
    ['SE4004', '毕业设计（论文）', 8, '考查', '王立新', '实践环节']
  ]
];

// 课表排课位置：[星期几, 开始节次]，依次分给各门课（3 学分以上排两次）
const SLOT_POOL = [
  [1, 1], [2, 3], [3, 1], [4, 5], [5, 3], [1, 5], [2, 1], [3, 5], [4, 3], [5, 1],
  [1, 3], [2, 5], [3, 3], [4, 1], [2, 7], [4, 7], [1, 7], [3, 9], [5, 5], [3, 7]
];
// 不排课、只在学期课程里列出的（周次文字）
const UNARRANGED_WEEKS = { GE3001: '1-8', GE3002: '1-8', SE4003: '1-16', SE4004: '1-16', PE1001: '', PE1002: '', PE2001: '', PE2002: '' };

const OTHER_COURSES = [
  ['高等数学Ⅱ', '郑国强'], ['大学英语Ⅲ', '周敏'], ['数字电路', '黄磊'], ['会计学原理', '钱芳'],
  ['市场营销学', '韩冰'], ['机械制图', '曹勇'], ['大学物理', '邓凯'], ['管理学', '谢婷'],
  ['电路分析', '黄磊'], ['工程力学', '曹勇'], ['经济学原理', '钱芳'], ['数据可视化', '何静']
];
const OTHER_CLASSES = ['25软件工程(本)1班', '25计算机科学与技术(本)2班', '24电子信息工程(本)1班',
  '24会计学(本)3班', '25机械设计制造及其自动化(本)1班', '24市场营销(本)2班'];

const SURNAMES = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾萧田董袁潘';
const GIVEN = ['子涵', '欣怡', '浩然', '梓轩', '雨桐', '宇航', '诗琪', '俊杰', '佳怡', '一鸣', '思彤', '博文',
  '可馨', '天宇', '若曦', '明轩', '嘉怡', '泽宇', '语嫣', '晨阳', '雅婷', '子墨', '梦瑶', '皓轩', '心怡', '文博'];

// FNV-1a：同样的输入永远得到同样的数，生成的数据前后一致
function hash(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function pad(n) {
  return n < 10 ? '0' + n : String(n);
}

function dayOf(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function fmt(date) {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function parseDate(text) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(text || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function firstMonday(year, month, day) {
  let date = new Date(year, month, day);
  while (date.getDay() !== 1) date = addDays(date, 1);
  return date;
}

// ---------- 学期 ----------

function termStart(academicYear, term) {
  return term === 1 ? firstMonday(academicYear, 8, 1) : firstMonday(academicYear + 1, 1, 24);
}

/** 测试账号读大三：入学 = 今天所在学年 - 2；八个学期首尾相接 */
function buildTerms(now) {
  const today = dayOf(now || new Date());
  const thisYear = today >= termStart(today.getFullYear(), 1) ? today.getFullYear() : today.getFullYear() - 1;
  const entrance = thisYear - 2;
  const terms = [];
  for (let i = 0; i < 8; i += 1) {
    const year = entrance + Math.floor(i / 2);
    const term = (i % 2) + 1;
    const start = termStart(year, term);
    const next = term === 1 ? termStart(year, 2) : termStart(year + 1, 1);
    const end = i === 7 ? addDays(start, 20 * 7 - 1) : addDays(next, -1);
    terms.push({
      index: i,
      id: String(year * 10 + term),
      code: year + '-' + (year + 1) + '-' + term,
      year: year + '-' + (year + 1),
      term,
      start,
      end,
      weeks: Math.ceil((end - start + DAY_MS) / (7 * DAY_MS)),
      courses: TERM_COURSES[i]
    });
  }
  const current = terms.find((t) => today >= t.start && today <= t.end) || terms[4];
  return { terms, current, today, entrance };
}

function findTerm(ctx, semesterId) {
  return ctx.terms.find((t) => t.id === String(semesterId)) || ctx.current;
}

// ---------- 教室 ----------

function allRooms() {
  const rooms = [];
  BUILDINGS.forEach((building, b) => {
    for (let floor = 1; floor <= 5; floor += 1) {
      for (let n = 1; n <= 8; n += 1) {
        const name = building.letter + '-' + floor + pad(n);
        const lab = building.letter === 'F';
        rooms.push({
          id: String((b + 1) * 1000 + floor * 100 + n),
          name,
          building,
          floor: String(floor),
          type: lab ? '实训室' : (n <= 2 ? '多媒体教室(大)' : '多媒体教室'),
          capacity: lab ? 48 : (n <= 2 ? 120 : 60)
        });
      }
    }
  });
  return rooms;
}

const ROOMS = allRooms();

function roomPayload(room) {
  return {
    address: PROFILE.campus + ' ' + room.building.name + ' ' + room.name,
    building: room.building.name,
    code: room.name,
    id: Number(room.id),
    name: room.name
  };
}

function pickRoom(key, lab) {
  const pool = ROOMS.filter((r) => (lab ? r.building.letter === 'F' : r.building.letter !== 'F'));
  return pool[Math.floor(hash(key) * pool.length)];
}

// ---------- 学生自己的课 ----------

function isLab(name) {
  return /实践|实训|设计（|课程设计|开发|实验/.test(name);
}

function lessonsOf(term) {
  let slot = 0;
  return term.courses.map((c, i) => {
    const code = c[0];
    const arranged = !(code in UNARRANGED_WEEKS);
    const times = arranged ? (c[2] >= 3 ? 2 : 1) : 0;
    const slots = [];
    for (let k = 0; k < times; k += 1) {
      const pos = SLOT_POOL[slot % SLOT_POOL.length];
      slot += 1;
      slots.push({ weekday: pos[0], startUnit: pos[1], endUnit: pos[1] + 1 });
    }
    const room = pickRoom('room|' + term.id + '|' + code, isLab(c[1]));
    return {
      lessonId: Number(term.id) * 100 + i + 1,
      code,
      lessonNo: code + '.0' + (1 + Math.floor(hash(code) * 4)),
      name: c[1],
      credits: c[2],
      examMode: c[3],
      teacher: c[4],
      group: c[5],
      slots,
      room,
      stdCount: 38 + Math.floor(hash('std|' + code) * 20),
      weekText: UNARRANGED_WEEKS[code] || ''
    };
  });
}

function teacherPayload(name) {
  return { code: String(1000 + Math.floor(hash('t|' + name) * 8999)), id: 200 + Math.floor(hash('tid|' + name) * 700), name };
}

function weekOf(term, date) {
  return Math.floor((dayOf(date) - term.start) / (7 * DAY_MS)) + 1;
}

function eachDate(startText, endText, fn) {
  const start = parseDate(startText);
  const end = parseDate(endText);
  if (!start || !end) return;
  for (let d = start; d <= end; d = addDays(d, 1)) fn(d);
}

function courseTables(ctx, semesterId, startText, endText) {
  const term = findTerm(ctx, semesterId);
  if (term.index > ctx.current.index) return []; // 未来学期教务里还没有数据
  const lessons = lessonsOf(term);
  const rows = [];
  eachDate(startText, endText, (date) => {
    if (date < term.start || date > term.end) return;
    const week = String(weekOf(term, date));
    lessons.forEach((lesson) => {
      lesson.slots.filter((s) => s.weekday === date.getDay()).forEach((s) => {
        rows.push({
          course_code: lesson.code,
          course_name: lesson.name,
          date: fmt(date),
          start_time: UNIT_TIMES[s.startUnit][0],
          end_time: UNIT_TIMES[s.endUnit][1],
          start_unit: s.startUnit,
          end_unit: s.endUnit,
          lesson_id: lesson.lessonId,
          lesson_no: lesson.lessonNo,
          rooms: [roomPayload(lesson.room)],
          teachclass_std_count: lesson.stdCount,
          teachers: [teacherPayload(lesson.teacher)],
          weeks: week,
          weekstate: week
        });
      });
    });
  });
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.start_unit - b.start_unit));
  return rows;
}

// ---------- 教室占用：同一间教室每周同一时间的课固定，学生自己的课占在自己的教室 ----------

function roomDay(ctx, room, date) {
  const term = ctx.terms.find((t) => date >= t.start && date <= t.end) || ctx.current;
  const weekday = date.getDay();
  const own = [];
  lessonsOf(term).forEach((lesson) => {
    if (lesson.room.id !== room.id) return;
    lesson.slots.filter((s) => s.weekday === weekday).forEach((s) => own.push({ lesson, slot: s }));
  });
  const rows = [];
  [1, 3, 5, 7, 9, 11].forEach((unit) => {
    const mine = own.find((o) => o.slot.startUnit === unit);
    if (mine) {
      rows.push({
        courseCode: mine.lesson.code, courseName: mine.lesson.name, lessonId: mine.lesson.lessonId,
        lessonNo: mine.lesson.lessonNo, teacher: mine.lesson.teacher,
        className: (ctx.entrance % 100) + PROFILE.major + '(本)1班', stdCount: mine.lesson.stdCount,
        startUnit: unit, endUnit: unit + 1
      });
      return;
    }
    const busy = weekday === 0 || weekday === 6 ? 0.08 : (unit <= 7 ? 0.42 : (unit === 9 ? 0.18 : 0.05));
    const key = room.id + '|' + weekday + '|' + unit + '|' + term.id;
    if (hash('busy|' + key) >= busy) return;
    const course = OTHER_COURSES[Math.floor(hash('course|' + key) * OTHER_COURSES.length)];
    rows.push({
      courseCode: 'GX' + (2000 + Math.floor(hash('code|' + course[0]) * 7000)),
      courseName: course[0],
      lessonId: 900000 + Math.floor(hash('lid|' + key) * 99999),
      lessonNo: 'GX.' + pad(1 + Math.floor(hash('no|' + key) * 30)),
      teacher: course[1],
      className: OTHER_CLASSES[Math.floor(hash('class|' + key) * OTHER_CLASSES.length)],
      stdCount: 30 + Math.floor(hash('n|' + key) * Math.min(room.capacity - 30, 60)),
      startUnit: unit,
      endUnit: unit + 1
    });
  });
  return { term, rows };
}

function occupyUnits(ctx, room, date) {
  const bits = '000000000000'.split('');
  roomDay(ctx, room, date).rows.forEach((r) => {
    for (let u = r.startUnit; u <= r.endUnit; u += 1) bits[u - 1] = '1';
  });
  return bits.join('');
}

function matchRooms(keyword) {
  const key = String(keyword || '').trim().toUpperCase();
  return key ? ROOMS.filter((r) => r.name.toUpperCase().indexOf(key) >= 0) : ROOMS.slice();
}

function searchRooms(keyword) {
  return matchRooms(keyword).map((room) => ({
    building_code: String(BUILDINGS.indexOf(room.building) + 101),
    building_name: room.building.name,
    campus_code: '1',
    campus_name: PROFILE.campus,
    capacity: room.capacity,
    code: room.name,
    id: room.id,
    name: room.name,
    type: room.type
  }));
}

function roomOccupancy(ctx, startText, endText, roomId, roomName, pageNo, pageSize) {
  const rooms = roomId ? ROOMS.filter((r) => r.id === String(roomId)) : matchRooms(roomName);
  const days = [];
  eachDate(startText, endText, (date) => {
    days.push({
      date: fmt(date),
      max_unit: 12,
      rooms: {
        data: rooms.map((room) => ({
          building_code: String(BUILDINGS.indexOf(room.building) + 101),
          building_name: room.building.name,
          campus_code: '1',
          campus_name: PROFILE.campus,
          floor: room.floor,
          occupy_units: occupyUnits(ctx, room, date),
          room_capacity: room.capacity,
          room_code: room.name,
          room_id: room.id,
          room_name: room.name,
          room_type: room.type
        })),
        max_page_no: 1,
        page_no: 1,
        page_size: pageSize || rooms.length,
        total_count: rooms.length
      }
    });
  });
  return days;
}

function roomTables(ctx, roomId, startText, endText) {
  const room = ROOMS.find((r) => r.id === String(roomId));
  if (!room) return [];
  const rows = [];
  eachDate(startText, endText, (date) => {
    const day = roomDay(ctx, room, date);
    const week = String(Math.max(1, weekOf(day.term, date)));
    day.rows.forEach((r) => {
      rows.push({
        course_code: r.courseCode,
        course_name: r.courseName,
        date: fmt(date),
        start_time: UNIT_TIMES[r.startUnit][0],
        end_time: UNIT_TIMES[r.endUnit][1],
        start_unit: r.startUnit,
        end_unit: r.endUnit,
        lesson_id: r.lessonId,
        lesson_no: r.lessonNo,
        rooms: [roomPayload(room)],
        teach_class_name: '班级:' + r.className,
        teachclass_std_count: r.stdCount,
        teachers: [teacherPayload(r.teacher)],
        weekday_name: WEEKDAY_NAMES[date.getDay()],
        weeks: week,
        weekstate: week
      });
    });
  });
  return rows;
}

// ---------- 成绩 ----------

function gpOf(score) {
  return score < 60 ? 0 : Math.round((score - 50)) / 10;
}

function grades(ctx) {
  let totalCredits = 0;
  let totalPoints = 0;
  const semesters = ctx.terms.filter((t) => t.index < ctx.current.index).reverse().map((term) => {
    let credits = 0;
    let points = 0;
    const lessons = lessonsOf(term).map((lesson) => {
      const score = 70 + Math.floor(hash('score|' + lesson.code) * 27);
      const usual = Math.min(100, score + 3 + Math.floor(hash('usual|' + lesson.code) * 6));
      const final = Math.max(60, Math.round((score - usual * 0.4) / 0.6));
      const gp = gpOf(score);
      credits += lesson.credits;
      points += gp * lesson.credits;
      return {
        code: lesson.lessonNo,
        course_code: lesson.code,
        course_credit: lesson.credits.toFixed(1),
        course_gp: gp.toFixed(1),
        course_name: lesson.name,
        exam_grades: [
          { passed: 'true', score_text: String(usual), type: '平时成绩' },
          { passed: 'true', score_text: String(final), type: '期末成绩' },
          { passed: 'true', score_text: String(score), type: '总评成绩' }
        ],
        id: lesson.lessonId,
        passed: 'true',
        score_text: String(score)
      };
    });
    totalCredits += credits;
    totalPoints += points;
    return {
      code: term.code,
      id: Number(term.id),
      lessons,
      semester_credits: credits.toFixed(1),
      semester_gp: (credits ? points / credits : 0).toFixed(2)
    };
  });
  return {
    semester_lessons: semesters,
    total_credits: totalCredits.toFixed(1),
    total_gp: (totalCredits ? totalPoints / totalCredits : 0).toFixed(2)
  };
}

// ---------- 考试：本学期按今天前后排，之前的学期都已考完 ----------

const EXAM_TIMES = [['09:00', '11:00'], ['14:00', '16:00'], ['08:30', '10:30'], ['15:00', '17:00']];
const CURRENT_EXAM_OFFSETS = [-9, -3, 4, 8, 11, 15];

function examTasks(ctx, semesterId) {
  const term = findTerm(ctx, semesterId);
  if (term.index > ctx.current.index) return []; // 未来学期教务里还没有数据
  const exams = lessonsOf(term).filter((l) => l.examMode === '考试');
  return exams.map((lesson, i) => {
    let date;
    if (term.index < ctx.current.index) date = addDays(term.start, 17 * 7 + i * 2);
    else date = addDays(ctx.today, CURRENT_EXAM_OFFSETS[i % CURRENT_EXAM_OFFSETS.length]);
    const time = EXAM_TIMES[i % EXAM_TIMES.length];
    const room = pickRoom('exam|' + term.id + '|' + lesson.code, false);
    return {
      course_code: lesson.code,
      course_name: lesson.name,
      date: fmt(date),
      exam_task_id: String(Number(term.id) * 100 + i + 1),
      exam_type: 0,
      exam_type_name: i === 0 && term.index === ctx.current.index ? '期中考试' : '期末考试',
      finished: date < ctx.today,
      lesson_id: lesson.lessonId,
      lesson_no: lesson.lessonNo,
      place_name: PROFILE.campus + ' ' + room.building.name + ' ' + room.name,
      time_start: time[0],
      time_end: time[1]
    };
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// ---------- 教材 ----------

const BOOKS = {
  SE1001: ['C程序设计（第五版）', '谭浩强', '清华大学出版社', '2017-08'],
  SE1003: ['Java核心技术 卷I（原书第12版）', 'Cay S. Horstmann', '机械工业出版社', '2022-06'],
  MA1001: ['高等数学（第八版）上册', '同济大学数学科学学院', '高等教育出版社', '2023-07'],
  MA1002: ['高等数学（第八版）下册', '同济大学数学科学学院', '高等教育出版社', '2023-07'],
  MA1003: ['线性代数（第七版）', '同济大学数学科学学院', '高等教育出版社', '2023-06'],
  MA2001: ['离散数学及其应用', '屈婉玲', '高等教育出版社', '2018-03'],
  MA2002: ['概率论与数理统计（第五版）', '盛骤', '高等教育出版社', '2020-01'],
  SE2001: ['数据结构（C语言版）', '严蔚敏', '清华大学出版社', '2018-02'],
  SE2002: ['计算机组成原理（第3版）', '唐朔飞', '高等教育出版社', '2020-08'],
  SE2004: ['算法设计与分析（第2版）', '屈婉玲', '清华大学出版社', '2016-05'],
  SE2005: ['数据库系统概论（第6版）', '王珊', '高等教育出版社', '2023-03'],
  SE2006: ['软件需求工程', '毋国庆', '机械工业出版社', '2018-01'],
  SE3001: ['计算机操作系统（第四版）', '汤小丹', '西安电子科技大学出版社', '2014-05'],
  SE3002: ['计算机网络（第8版）', '谢希仁', '电子工业出版社', '2021-06'],
  SE3003: ['软件设计与体系结构（第2版）', '秦航', '清华大学出版社', '2019-07'],
  SE3004: ['Java EE企业级应用开发教程', '黑马程序员', '人民邮电出版社', '2021-03'],
  SE3005: ['软件测试技术', '朱少民', '人民邮电出版社', '2020-09'],
  SE3007: ['软件项目管理（第2版）', '覃征', '清华大学出版社', '2019-02'],
  SE3008: ['人工智能导论（第5版）', '王万良', '高等教育出版社', '2020-08'],
  SE3009: ['编译原理（第2版）', 'Alfred V. Aho', '机械工业出版社', '2009-01'],
  GE1003: ['新视野大学英语读写教程1（第四版）', '郑树棠', '外语教学与研究出版社', '2021-07'],
  GE1004: ['新视野大学英语读写教程2（第四版）', '郑树棠', '外语教学与研究出版社', '2021-07']
};

// 编出来的 ISBN（带正确的校验位），不对应真实书号
function fakeIsbn(code) {
  const body = '978730' + String(1000000 + Math.floor(hash('isbn|' + code) * 8999999)).slice(0, 6);
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(body[i]) * (i % 2 ? 3 : 1);
  return body + ((10 - (sum % 10)) % 10);
}

function textbooks(ctx, semesterId) {
  const term = findTerm(ctx, semesterId);
  if (term.index > ctx.current.index) return []; // 未来学期教务里还没有数据
  return lessonsOf(term).filter((l) => BOOKS[l.code]).map((lesson) => {
    const book = BOOKS[lesson.code];
    return {
      author: book[1],
      courseCode: lesson.code,
      courseName: lesson.name,
      id: term.id + lesson.code,
      isbn: fakeIsbn(lesson.code),
      name: book[0],
      press: book[2]
    };
  });
}

function textbookDetail(bookId) {
  const code = String(bookId || '').slice(5);
  const book = BOOKS[code];
  if (!book) return [];
  return [{
    title: '教材基本信息',
    type: 'list',
    content: [
      { content: book[0], title: '教材名称', type: 'text' },
      { content: '否', title: '是否自编', type: 'text' },
      { content: book[1], title: '作者', type: 'text' },
      { content: fakeIsbn(code), title: 'ISBN/编号', type: 'text' },
      { content: book[2], title: '出版社', type: 'text' },
      { content: book[3], title: '出版年月', type: 'text' },
      { title: '版次', type: 'text' },
      { content: '本科教材', title: '教材类型', type: 'text' },
      { content: '', title: '获奖等级', type: 'text' },
      { title: '教材说明', type: 'textarea' },
      { content: '', title: '备注', type: 'textarea' }
    ]
  }];
}

// ---------- 学期全部课程 / 培养方案 ----------

function semesterLessons(ctx, semesterId) {
  const term = findTerm(ctx, semesterId);
  if (term.index > ctx.current.index) return { arrange_lessons: [], unarrange_lessons: [] };
  const lessons = lessonsOf(term);
  const weekRange = '1-' + term.weeks + '周';
  return {
    arrange_lessons: lessons.filter((l) => l.slots.length).map((l) => ({
      lesson_id: l.lessonId,
      course_name: l.name,
      course_code: l.code,
      teachers: [{ name: l.teacher }],
      teachclass_std_count: l.stdCount,
      lesson_arrange: l.slots.map((s) => WEEKDAY_NAMES[s.weekday] + '[' + s.startUnit + '-' + s.endUnit + '节] '
        + weekRange + ' ' + l.room.name + ' ' + l.teacher)
    })),
    unarrange_lessons: lessons.filter((l) => !l.slots.length).map((l) => ({
      lesson_id: l.lessonId,
      course_name: l.name,
      course_code: l.code,
      teachers: [{ name: l.teacher }],
      teachclass_std_count: l.stdCount,
      weekstate: l.weekText
    }))
  };
}

const PLAN_GROUPS = ['通识必修', '学科基础', '专业核心', '专业选修', '实践环节'];

function planCourses(ctx) {
  const list = [];
  ctx.terms.forEach((term) => {
    lessonsOf(term).forEach((l) => {
      if (l.group) list.push({ lesson: l, term });
    });
  });
  return list;
}

function myPlan(ctx) {
  const courses = planCourses(ctx);
  return {
    name: ctx.entrance + ' ' + PROFILE.major,
    plan_type: 'major',
    plan_course_groups: PLAN_GROUPS.map((group) => ({
      name: group,
      plan_course_groups: [],
      plan_courses: courses.filter((c) => c.lesson.group === group).map((c) => ({
        id: 'p' + c.lesson.code,
        course_code: c.lesson.code,
        course_name: c.lesson.name,
        credits: c.lesson.credits,
        compulsory: group !== '专业选修'
      }))
    }))
  };
}

function planCourseDetail(ctx, planCourseId) {
  const code = String(planCourseId || '').replace(/^p/, '');
  const hit = planCourses(ctx).find((c) => c.lesson.code === code);
  if (!hit) return [];
  return [{
    title: '课程信息',
    type: 'list',
    content: [
      { title: '课程代码', content: hit.lesson.code },
      { title: '课程名称', content: hit.lesson.name },
      { title: '学分', content: String(hit.lesson.credits) },
      { title: '总学时', content: String(Math.round(hit.lesson.credits * 16)) },
      { title: '考核方式', content: hit.lesson.examMode },
      { title: '建议修读学期', content: '第' + (hit.term.index + 1) + '学期' },
      { title: '开课院系', content: PROFILE.depart }
    ]
  }];
}

// ---------- 上课学生 ----------

function lessonStudents(ctx, lessonId) {
  let count = 42;
  ctx.terms.forEach((term) => {
    lessonsOf(term).forEach((l) => {
      if (String(l.lessonId) === String(lessonId)) count = l.stdCount;
    });
  });
  const year = String(ctx.entrance % 100);
  const students = [];
  for (let i = 0; i < count; i += 1) {
    const key = lessonId + '|' + i;
    students.push({
      name: SURNAMES[Math.floor(hash('s|' + key) * SURNAMES.length)] + GIVEN[Math.floor(hash('g|' + key) * GIVEN.length)],
      code: year + '0301' + pad(1 + Math.floor(i / 40)) + pad((i % 40) + 1)
    });
  }
  if (students.length) students[Math.floor(hash('me|' + lessonId) * students.length)] = { name: PROFILE.name, code: DEMO_USERNAME };
  return students;
}

// ---------- 账号 ----------

function loginData() {
  return {
    access_method: 'app',
    cur_identity: '0',
    identitys: '0',
    login_status: 'true',
    roleId: '1',
    roleIds: '1',
    role_info: [{ identity: '0', roleId: 1, roleName: '学生' }],
    secret: DEMO_SECRET,
    token: DEMO_TOKEN,
    user_info: {
      birthday: PROFILE.birthday,
      biz_type_infos: [{ name: '本科', id: '1' }],
      account_email: '',
      gender: PROFILE.gender,
      user_code: DEMO_USERNAME,
      mobile_phone: '',
      user_name: PROFILE.name,
      ancestral_addr: '',
      depart_name: PROFILE.depart
    }
  };
}

function userDetail(ctx) {
  const t = (title, content) => ({ content, title, type: 'text' });
  const y = ctx.entrance;
  return [
    {
      title: '学籍信息',
      type: 'list',
      content: [
        t('学号', DEMO_USERNAME), t('中文姓名', PROFILE.name), t('英文姓名', ''), t('性别', PROFILE.gender),
        t('年级', String(y)), t('学制', '4.0'), t('学历层次', '本科'), t('学生类别', '默认类别'),
        t('学习形式', '普通全日制'), t('管理部门', PROFILE.depart), t('专业院系', PROFILE.depart),
        t('专业', PROFILE.major), t('专业方向', ''), t('校区', PROFILE.campus),
        t('班级', (y % 100) + PROFILE.major + '(本)1班'), t('培养方案', y + ' ' + PROFILE.major),
        t('入学日期', fmt(termStart(y, 1))), t('预毕业时间', (y + 4) + '-07-01'),
        t('是否在籍', '是'), t('是否在校', '是'), t('是否有学籍', '是')
      ]
    },
    {
      title: '基本信息',
      type: 'list',
      content: [t('民族', '汉族'), t('政治面貌', '共青团员'), t('出生年月', PROFILE.birthday), t('籍贯', '')]
    },
    {
      title: '个人联系信息',
      type: 'list',
      content: [t('电话', ''), t('手机', ''), t('地址', ''), t('邮箱', '')]
    }
  ];
}

// ---------- 对外 ----------

function isDemoLogin(username, password) {
  return String(username || '').trim() === DEMO_USERNAME && String(password || '') === DEMO_PASSWORD;
}

function isDemoAuth(auth) {
  return !!(auth && auth.token === DEMO_TOKEN);
}

/** 登录成功后记下这台手机登的是不是测试账号（登录页据此隐藏学习助手） */
function markDevice(auth) {
  try {
    if (isDemoAuth(auth)) wx.setStorageSync(DEMO_DEVICE_KEY, true);
    else wx.removeStorageSync(DEMO_DEVICE_KEY);
  } catch (err) { /* 存不了只影响登录页入口 */ }
}

/** 当前登录的是测试账号：纯本地，不调任何云函数（次数、公告刷新、访问上报、通知中心） */
function isDemoSession() {
  try {
    return isDemoAuth(wx.getStorageSync('auth'));
  } catch (err) {
    return false;
  }
}

function isDemoDevice() {
  try {
    return !!wx.getStorageSync(DEMO_DEVICE_KEY);
  } catch (err) {
    return false;
  }
}

// api 函数名 → 测试账号的返回（参数与 api.js 一致，去掉第一个 auth）
const HANDLERS = {
  checkToken: () => ({ valid: true }),
  getGrades: (ctx) => grades(ctx),
  getMaxUnit: () => ({ max_unit: 12 }),
  getCourseTables: (ctx, bizTypeId, semesterId, start, end) => courseTables(ctx, semesterId, start, end),
  getExamTasks: (ctx, bizTypeId, semesterId) => examTasks(ctx, semesterId),
  getSemesters: (ctx) => ({
    cur_semester_id: ctx.current.id,
    semesters: ctx.terms.slice().reverse().map((t) => ({
      code: t.code,
      end_date: fmt(t.end),
      id: t.id,
      name: String(t.term),
      season: t.term === 1 ? '秋' : '春',
      start_date: fmt(t.start),
      week_start_day: 1,
      year: t.year
    }))
  }),
  getUserDetail: (ctx) => userDetail(ctx),
  getCampusBuildings: () => [{
    id: '1',
    name: PROFILE.campus,
    buildings: BUILDINGS.map((b, i) => ({ id: String(i + 101), name: b.name }))
  }],
  getBuildingRoomSchedules: (ctx, start, end, buildingId) => {
    const b = BUILDINGS[Number(buildingId) - 101];
    return b ? roomOccupancy(ctx, start, end, '', b.letter + '-', 1, 0) : [];
  },
  searchRoomsByName: (ctx, roomName) => searchRooms(roomName),
  getRoomOccupancy: (ctx, start, end, roomId, roomName, pageNo, pageSize) => roomOccupancy(ctx, start, end, roomId, roomName, pageNo, pageSize),
  getRoomTables: (ctx, bizTypeId, semesterId, roomId, week, start, end) => roomTables(ctx, roomId, start, end),
  getLessonStudents: (ctx, lessonId) => lessonStudents(ctx, lessonId),
  getSemesterLessons: (ctx, bizTypeId, semesterId) => semesterLessons(ctx, semesterId),
  getMyPlan: (ctx) => myPlan(ctx),
  getPlanCourseDetail: (ctx, planCourseId) => planCourseDetail(ctx, planCourseId),
  getTextbookSemesters: (ctx) => HANDLERS.getSemesters(ctx),
  getTextbooks: (ctx, bizTypeId, semesterId) => textbooks(ctx, semesterId),
  getTextbookDetail: (ctx, bookId) => textbookDetail(bookId)
};

/** 测试账号调某个接口：返回一份新的数据（页面改了也不影响下次） */
function respond(name, args, now) {
  const handler = HANDLERS[name];
  if (!handler) return Promise.reject(new Error('测试账号暂不支持这个功能'));
  try {
    const data = handler.apply(null, [buildTerms(now)].concat(args));
    return Promise.resolve(JSON.parse(JSON.stringify(data)));
  } catch (err) {
    return Promise.reject(err);
  }
}

/** 包住 api 模块：测试账号走本地数据，其它账号原样请求教务 */
function install(api) {
  if (!api || api.__demoInstalled) return api;
  Object.keys(api).forEach((name) => {
    const original = api[name];
    if (typeof original !== 'function' || name === 'isConnectivityError') return;
    if (name === 'login') {
      api.login = function (username, password) {
        if (isDemoLogin(username, password)) return Promise.resolve(loginData());
        return original.apply(this, arguments);
      };
      return;
    }
    api[name] = function (auth) {
      if (isDemoAuth(auth)) return respond(name, Array.prototype.slice.call(arguments, 1));
      return original.apply(this, arguments);
    };
  });
  Object.defineProperty(api, '__demoInstalled', { value: true });
  return api;
}

module.exports = {
  DEMO_USERNAME,
  DEMO_PASSWORD,
  isDemoLogin,
  isDemoAuth,
  isDemoSession,
  isDemoDevice,
  markDevice,
  install,
  respond,
  buildTerms
};
