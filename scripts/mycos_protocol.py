"""HTTP-only login and read-only pending-course query for tsguas.mycospxk.com.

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


class ProtocolError(Exception):
    """Transport succeeded but the platform rejected or malformed the request."""


def encode_request(envelope):
    text = json.dumps(envelope, ensure_ascii=False, separators=(",", ":"))
    encrypted = AES.new(WIRE_KEY, AES.MODE_ECB).encrypt(
        pad((text + WIRE_SUFFIX).encode("utf-8"), AES.block_size)
    )
    return base64.b64encode(encrypted)


def encrypt_password(account, password, key_info):
    plaintext = password + PASSWORD_SEPARATOR + account
    if not plaintext.isascii():
        raise ValueError("This prototype is verified for ASCII account/password inputs only")
    key = RSA.construct((int(key_info["PublicValue"], 16), int(key_info["PublicKey"], 16)))
    cipher = PKCS1_v1_5.new(key)
    plaintext = plaintext.encode("ascii")
    chunk_size = key.size_in_bytes() - 11
    blocks = []
    for offset in range(0, len(plaintext), chunk_size):
        block = cipher.encrypt(plaintext[offset:offset + chunk_size]).hex().lstrip("0") or "0"
        blocks.append(block.zfill((len(block) + 3) // 4 * 4))
    return " ".join(blocks)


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
        key_info = self.call("Login/GetPublicKey")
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

    def close(self):
        self.context.clear()
        self.http.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--account", help="Test account; prompted if omitted")
    parser.add_argument("--output", type=Path, default=Path("api-output/mycos/pending-courses.json"))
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
        print(json.dumps({"logged_in": True, "semester": report["semester"], "course_count": report["course_count"],
                          "evaluation_target_count": report["evaluation_target_count"], "output": str(args.output)}, ensure_ascii=False))
    except (ProtocolError, requests.RequestException, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    finally:
        client.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
