"""HTTP-only client for tsguas.mycospxk.com.

Covers login, pending-course listing, teacher-evaluation questionnaires and
submitting a complete evaluation for every teacher of a course.

Dependencies: requests, pycryptodome. Credentials are prompted, never logged or
saved. ``context`` contains a live session token and must stay server-side.
"""

import argparse
import base64
import datetime as dt
import getpass
import json
from pathlib import Path
import sys
import time

import requests
from Crypto.Cipher import AES, PKCS1_v1_5
from Crypto.PublicKey import RSA
from Crypto.Util.Padding import pad


ORIGIN = "https://tsguas.mycospxk.com"
LOGIN_PAGE = ORIGIN + "/index.html?v=4.9.0#/user/login"
# Public frontend protocol constants, not account credentials.
WIRE_KEY = b"nfZYwnW2ppQc3CXr"
WIRE_SUFFIX = "d^PrEK&c"
PASSWORD_SEPARATOR = "bXljb3M="
SESSION_FIELDS = ("Token", "Code", "RoleID", "UniversityCode", "CurrentSemester", "DegreeLevel")
SUBJECT_SINGLE_SELECT = 1
SUBJECT_TEXT = 4
# 评教文本框必填，统一填一句正面评价（不含换行，长度短于上限）
BEST_EVALUATION_COMMENT = "老师认真负责，讲解清晰，收获很大。"


class ProtocolError(Exception):
    """Transport succeeded but the platform rejected or malformed the request."""


def encode_request(envelope):
    text = json.dumps(envelope, ensure_ascii=False, separators=(",", ":"))
    encrypted = AES.new(WIRE_KEY, AES.MODE_ECB).encrypt(
        pad((text + WIRE_SUFFIX).encode("utf-8"), AES.block_size)
    )
    return base64.b64encode(encrypted)


def rsa_encrypt_text(text, key_info):
    """Encrypt an ASCII string the way the site does (chunked PKCS#1 v1.5 hex blocks)."""
    if not text.isascii():
        raise ValueError("This prototype is verified for ASCII inputs only")
    key = RSA.construct((int(key_info["PublicValue"], 16), int(key_info["PublicKey"], 16)))
    cipher = PKCS1_v1_5.new(key)
    plaintext = text.encode("ascii")
    chunk_size = key.size_in_bytes() - 11
    blocks = []
    for offset in range(0, len(plaintext), chunk_size):
        block = cipher.encrypt(plaintext[offset:offset + chunk_size]).hex().lstrip("0") or "0"
        blocks.append(block.zfill((len(block) + 3) // 4 * 4))
    return " ".join(blocks)


def encrypt_password(account, password, key_info):
    return rsa_encrypt_text(password + PASSWORD_SEPARATOR + account, key_info)


def best_subjects(questionnaire, comment=BEST_EVALUATION_COMMENT):
    """Answer every question with the best option (highest SortNumber) and a positive comment.

    The Final questionnaires verified on this site only contain single-select
    rating questions and one required free-text suggestion question. Anything
    else raises instead of being silently skipped.
    """
    subjects = []
    items = sorted(questionnaire.get("Items", []), key=lambda item: item.get("SortNumber", 0))
    for item in items:
        kind = item.get("SubjectType")
        options = [o for o in item.get("Props", {}).get("Items", {}).get("Options", [])
                   if not o.get("IsHide")]
        if kind == SUBJECT_SINGLE_SELECT:
            if not options:
                raise ProtocolError(f"Question {item.get('Id')} has no options")
            best = max(options, key=lambda o: (o.get("SortNumber", 0), o.get("Id", 0)))
            subjects.append({"SubjectId": item["Id"], "SubjectItems": [{"OptionId": best["Id"]}]})
        elif kind == SUBJECT_TEXT:
            if not options:
                raise ProtocolError(f"Question {item.get('Id')} has no option id")
            subjects.append({
                "SubjectId": item["Id"],
                "SubjectItems": [{"OptionId": options[0]["Id"], "ItemValue": comment}],
            })
        else:
            raise ProtocolError(f"Unsupported subject type {kind} on question {item.get('Id')}")
    if not subjects:
        raise ProtocolError("Questionnaire has no questions")
    return subjects


class MycosClient:
    def __init__(self, session=None, log=None):
        self.http = session if session is not None else requests.Session()
        self.http.headers.update({
            "Accept": "application/json",
            "Content-Type": "application/json; charset=utf-8",
            "Referer": ORIGIN + "/index.html?v=4.9.0",
            "Origin": ORIGIN,
        })
        self.context = {}
        self.log = log
        self._key_info = None
        self._questionnaires = {}

    def public_key_info(self):
        if self._key_info is None:
            self._key_info = self.call("Login/GetPublicKey")
        return self._key_info

    def auth_key(self, detail_id):
        """RSA-encrypted "{DetailId}&{PersonCode}" required by SaveAnswer."""
        return rsa_encrypt_text(f"{detail_id}&{self.context['Code']}", self.public_key_info())

    def envelope(self, api, params, service, page_context=None, semester=None):
        system = {
            "DegreeLevel": 0,
            **{k: self.context[k] for k in ("Token", "UniversityCode") if k in self.context},
            "ApiName": api,
            "ClientTime": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "ClientType": 0,
            "RequestOriginPageAddress": LOGIN_PAGE,
        }
        if self.context.get("Code"):
            system["UserCode"] = self.context["Code"]
        if service:
            system["SERVICE_TYPE"] = service
        if page_context is not None:
            system["PageContext"] = page_context
        if semester is not None:
            system["Semester"] = semester
        return {"SystemParams": system, "RequestParams": params}

    def call(self, api, params=None, service="apiservice", page_context=None, semester=None):
        body = encode_request(self.envelope(api, {} if params is None else params, service, page_context, semester))
        url = ORIGIN + "/" + service + "/" + api if service else ORIGIN + "/service/apis.do"
        query = None if service else {"ApiName": api}
        started = time.monotonic()
        response = self.http.post(url, params=query, data=body, timeout=(10, 65))
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise ProtocolError(f"{api}: expected an object response")
        if self.log:
            self.log({"api": api, "http": response.status_code,
                      "seconds": round(time.monotonic() - started, 3),
                      "status": data.get("Status"), "success": data.get("Success"), "code": data.get("Code")})
        if data.get("Code") or data.get("Success") is False:
            raise ProtocolError(f"{api}: {data.get('Code')} / {data.get('Message')}")
        if data.get("Token"):
            self.context["Token"] = data["Token"]
        return data.get("Value")

    def initialize(self):
        return self.call("University/GetCurrentUniversityInfo")

    def login(self, account, password):
        self.context.clear()
        self._questionnaires.clear()
        key_info = self.public_key_info()
        context = self.call("Login/GetEntity", {
            "Name": account, "Password": encrypt_password(account, password, key_info), "type": "account",
        })
        self.context.update({key: context[key] for key in SESSION_FIELDS if key in context})
        if not self.context.get("Token"):
            raise ProtocolError("Login response did not contain a session token")

    def _pages(self, api, params, service, semester, page_size=50):
        items = []
        page = 1
        while True:
            result = self.call(api, params, service, {"PageIndex": page, "PageSize": page_size}, semester)
            batch = result["Items"]
            items.extend(batch)
            if len(items) >= result["TotalCount"]:
                return items
            if not batch:
                raise ProtocolError(f"{api}: received an incomplete page sequence")
            page += 1

    def pending_tasks(self):
        return self._pages("Mycos.JP.MyTask.MyTask.GetMyTaskItemByAnswerStatus",
                           {"Status": "UnFinished", "IsIncludeHistorySemester": 1},
                           "", self.context["CurrentSemester"])

    def pending_courses(self, task):
        if task["EvaCode"] != "Final":
            raise ProtocolError(f"Course details for evaluation type {task['EvaCode']} are not implemented")
        # This endpoint's EvaType/EvaCode naming differs from the task-list API.
        return self._pages("FinalMyTask/GetMyTaskItemDetailAsync", {
            "TaskId": task["TaskId"], "EvaType": task["EvaCode"],
            "EvaCode": task["EvaType"], "StatusNew": 1,
        }, "questionnaire", task["Semester"])

    def read_pending(self):
        tasks = self.pending_tasks()
        rows = []
        for task in tasks:
            for course in self.pending_courses(task):
                rows.append({
                    "task_id": task["TaskId"], "task_name": task["QuestionnaireName"],
                    "semester": task["Semester"], "deadline": task["EndTime"],
                    "course_name": course["CourseName"], "course_code": course["CourseCode"],
                    "teacher_names": course.get("TeacherNames", ""), "class_name": course.get("ClassNo", ""),
                    "questionnaire_id": course["QuestionnaireId"],
                    "status": course.get("Status"), "task_status": course.get("TaskStatus"),
                })
        return {
            "source": ORIGIN, "semester": self.context["CurrentSemester"],
            "retrieved_at": dt.datetime.now().isoformat(timespec="seconds"),
            "course_count": len(rows),
            "evaluation_target_count": sum(t["TotalAnswerCount"] - t["AnsweredCount"] for t in tasks),
            "tasks": [{key: task[key] for key in ("TaskId", "QuestionnaireName", "EvaCode", "Semester", "EndTime", "TotalAnswerCount", "AnsweredCount")} for task in tasks],
            "courses": rows,
        }

    @staticmethod
    def _course_fields(course):
        """Accept both raw API rows (CourseCode/QuestionnaireId) and read_pending rows."""
        code = course.get("CourseCode", course.get("course_code"))
        qid = course.get("QuestionnaireId", course.get("questionnaire_id"))
        name = course.get("CourseName", course.get("course_name", ""))
        if not code or qid is None:
            raise ProtocolError("Course row is missing CourseCode or QuestionnaireId")
        return name, code, qid

    def final_header(self, task, course):
        """Per-teacher evaluation targets (DetailId / AnswerStatus) for one course."""
        _, code, qid = self._course_fields(course)
        header = self.call("FinalTaskAndQuestionnaire/GetFinalQuestionnaireHeaderAsync", {
            "PersonCode": self.context["Code"], "QuestionnaireId": qid, "QId": qid,
            "TaskId": task["TaskId"], "QuestionnaireType": "Final", "CourseCode": code,
        }, "questionnaire", semester=task["Semester"])
        courses = header.get("CourseList") if isinstance(header, dict) else None
        if not courses:
            raise ProtocolError(f"Course {code} has no evaluation header")
        return header

    def final_questionnaire(self, task, questionnaire_id):
        """Question definitions for a Final questionnaire (cached per session)."""
        if questionnaire_id not in self._questionnaires:
            questionnaire = self.call("FinalTaskAndQuestionnaire/GetFinalQuestionnaireAsync", {
                "QuestionnaireType": "Final", "Id": questionnaire_id,
            }, "questionnaire", semester=task["Semester"])
            if not isinstance(questionnaire, dict) or not questionnaire.get("Items"):
                raise ProtocolError(f"Questionnaire {questionnaire_id} has no questions")
            self._questionnaires[questionnaire_id] = questionnaire
        return self._questionnaires[questionnaire_id]

    def submit_final(self, task, questionnaire, detail_id, subjects, elapsed_seconds=60):
        """Submit one teacher's evaluation (SaveAnswer with RSA AuthKey)."""
        result = self.call("Mycos.JP.Questionnaire.SaveAnswer", {
            "QuestionnaireId": questionnaire["Id"], "TaskId": int(task["TaskId"]),
            "QuestionnaireType": "Final", "Version": str(questionnaire["Version"]),
            "PersonCode": self.context["Code"], "TotalAnsweredSecond": max(60, int(elapsed_seconds)),
            "ClientType": 0, "DetailId": detail_id, "AuthKey": self.auth_key(detail_id),
            "IsChange": 0, "Subjects": subjects,
        }, "", semester=task["Semester"])
        if result is not True:
            raise ProtocolError(f"SaveAnswer rejected for DetailId {detail_id}: {result!r}")
        return result

    def evaluate_course(self, task, course, comment=BEST_EVALUATION_COMMENT, dry_run=False):
        """Fill every question with the best option and submit for each unanswered teacher."""
        started = time.monotonic()
        name, code, qid = self._course_fields(course)
        header = self.final_header(task, course)
        teachers = header["CourseList"][0].get("TeacherList") or []
        if not teachers:
            raise ProtocolError(f"Course {code} has no teacher evaluation targets")
        questionnaire = self.final_questionnaire(task, qid)
        subjects = best_subjects(questionnaire, comment)
        submitted, skipped = [], []
        for teacher in teachers:
            detail_id = teacher.get("DetailId")
            name = teacher.get("TeacherName", "")
            status = teacher.get("AnswerStatus")
            if status == 2:
                skipped.append({"teacher_name": name, "detail_id": detail_id})
            elif status == 0:
                if detail_id is None:
                    raise ProtocolError(f"Teacher {name} has no DetailId")
                if not dry_run:
                    self.submit_final(task, questionnaire, detail_id, subjects,
                                      max(60, int(time.monotonic() - started)))
                submitted.append({"teacher_name": name, "detail_id": detail_id})
            else:
                raise ProtocolError(f"Teacher {name} has unexpected AnswerStatus {status}")
        return {
            "course_name": name, "course_code": code,
            "questionnaire_id": qid, "question_count": len(subjects),
            "submitted": submitted, "skipped": skipped, "dry_run": dry_run,
        }

    def close(self):
        self.context.clear()
        self.http.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--account", help="Test account; prompted if omitted")
    parser.add_argument("--output", type=Path, default=Path("api-output/mycos/pending-courses.json"))
    parser.add_argument("--evaluate", action="append", default=[], metavar="COURSE_CODE",
                        help="Fill and submit best answers for this course code (repeatable)")
    parser.add_argument("--evaluate-all", action="store_true",
                        help="Fill and submit best answers for every pending course")
    parser.add_argument("--dry-run", action="store_true", help="Build the evaluation payloads but do not submit")
    args = parser.parse_args()
    client = MycosClient(log=lambda record: print(json.dumps(record), file=sys.stderr, flush=True))
    try:
        client.initialize()
        account = args.account or input("Test account: ").strip()
        password = getpass.getpass("Password (not saved): ")
        try:
            client.login(account, password)
        finally:
            del password
        report = client.read_pending()
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        tasks = {task["TaskId"]: task for task in client.pending_tasks()}
        results = []
        codes = [row["course_code"] for row in report["courses"]] if args.evaluate_all else args.evaluate
        for code in codes:
            matches = [row for row in report["courses"] if row["course_code"] == code]
            if not matches:
                results.append({"course_code": code, "error": "not in the pending list"})
                continue
            results.append(client.evaluate_course(tasks[matches[0]["task_id"]], matches[0],
                                                  dry_run=args.dry_run))
        summary = {"logged_in": True, "semester": report["semester"], "course_count": report["course_count"],
                   "evaluation_target_count": report["evaluation_target_count"], "output": str(args.output)}
        if results:
            summary["evaluations"] = results
        print(json.dumps(summary, ensure_ascii=False))
    except (ProtocolError, requests.RequestException, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    finally:
        client.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
