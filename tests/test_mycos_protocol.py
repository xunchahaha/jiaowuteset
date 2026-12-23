import base64
import json
import unittest
from unittest.mock import Mock

from Crypto.Cipher import AES, PKCS1_v1_5
from Crypto.PublicKey import RSA
from Crypto.Util.Padding import unpad

from scripts.mycos_protocol import (
    BEST_EVALUATION_COMMENT, MycosClient, ORIGIN, PASSWORD_SEPARATOR, ProtocolError,
    WIRE_KEY, WIRE_SUFFIX, best_subjects, encode_request, encrypt_password, rsa_encrypt_text,
)


class ProtocolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key = RSA.generate(1024)
        cls.key_info = {"PublicValue": format(cls.key.n, "x"), "PublicKey": format(cls.key.e, "x")}

    def client(self):
        session = Mock()
        session.headers = {}
        return MycosClient(session=session)

    def test_wire_encoding_matches_envelope_and_suffix(self):
        envelope = {"SystemParams": {"ApiName": "fixture"}, "RequestParams": {"Name": "课程"}}
        actual = unpad(AES.new(WIRE_KEY, AES.MODE_ECB).decrypt(base64.b64decode(encode_request(envelope))), AES.block_size).decode()
        self.assertTrue(actual.endswith(WIRE_SUFFIX))
        self.assertEqual(json.loads(actual[:-len(WIRE_SUFFIX)]), envelope)

    def test_password_encryption_interoperates_with_standard_rsa(self):
        for password in ("test-password", "x" * 200):
            with self.subTest(length=len(password)):
                result = encrypt_password("TEST_USER", password, self.key_info)
                blocks = [bytes.fromhex(part).rjust(self.key.size_in_bytes(), b"\0") for part in result.split()]
                plain = b"".join(PKCS1_v1_5.new(self.key).decrypt(block, b"invalid") for block in blocks)
                self.assertEqual(plain.decode(), password + PASSWORD_SEPARATOR + "TEST_USER")

    def test_ascii_scope_is_explicit(self):
        with self.assertRaises(ValueError):
            encrypt_password("TEST_USER", "测试", self.key_info)

    def test_session_and_pagination_go_in_system_parameters(self):
        client = self.client()
        client.context = {"Token": "fixture-token", "Code": "TEST_USER", "UniversityCode": "TEST_SCHOOL"}
        envelope = client.envelope("fixture", {"Status": "UnFinished"}, "questionnaire", {"PageIndex": 2, "PageSize": 50}, "TEST_TERM")
        self.assertEqual(envelope["SystemParams"]["Token"], "fixture-token")
        self.assertEqual(envelope["SystemParams"]["Semester"], "TEST_TERM")
        self.assertEqual(envelope["SystemParams"]["PageContext"]["PageIndex"], 2)
        self.assertNotIn("Token", envelope["RequestParams"])

    def test_login_retains_only_session_fields(self):
        client = self.client()
        client.call = Mock(side_effect=[self.key_info, {"Token": "fixture-token", "Code": "TEST_USER", "Password": "not-retained", "Tel": "not-retained"}])
        client.login("TEST_USER", "fixture-password")
        self.assertEqual(client.context, {"Token": "fixture-token", "Code": "TEST_USER"})

    def test_business_failure_is_not_a_successful_http_200(self):
        client = self.client()
        client.http.post.return_value.json.return_value = {"Status": 500, "Success": False, "Code": "-5", "Message": "System Exception"}
        with self.assertRaises(ProtocolError):
            client.call("Login/GetEntity")

    def test_legacy_success_and_token_refresh(self):
        client = self.client()
        client.http.post.return_value.json.return_value = {"Value": {"Items": []}, "Token": "fixture-new-token"}
        self.assertEqual(client.call("fixture", service=""), {"Items": []})
        self.assertEqual(client.context["Token"], "fixture-new-token")
        self.assertEqual(client.http.post.call_args.args[0], ORIGIN + "/service/apis.do")
        self.assertEqual(client.http.post.call_args.kwargs["params"], {"ApiName": "fixture"})

    def test_pagination_collects_all_rows_once(self):
        client = self.client()
        client.call = Mock(side_effect=[{"Items": [1, 2], "TotalCount": 3}, {"Items": [3], "TotalCount": 3}])
        self.assertEqual(client._pages("fixture", {}, "", "TERM", 2), [1, 2, 3])
        self.assertEqual(client.call.call_args_list[1].args[3]["PageIndex"], 2)

    def test_empty_page_is_not_silently_reported_complete(self):
        client = self.client()
        client.call = Mock(return_value={"Items": [], "TotalCount": 3})
        with self.assertRaises(ProtocolError):
            client._pages("fixture", {}, "", "TERM")

    def test_final_endpoint_parameter_names_match_frontend(self):
        client = self.client()
        client._pages = Mock(return_value=[])
        client.pending_courses({"TaskId": "TASK", "EvaCode": "Final", "EvaType": 1, "Semester": "TERM"})
        self.assertEqual(client._pages.call_args.args, (
            "FinalMyTask/GetMyTaskItemDetailAsync",
            {"TaskId": "TASK", "EvaType": "Final", "EvaCode": 1, "StatusNew": 1}, "questionnaire", "TERM"))

    def test_unimplemented_types_are_not_silently_dropped(self):
        with self.assertRaises(ProtocolError):
            self.client().pending_courses({"EvaCode": "Lesson"})

    def test_close_clears_session(self):
        client = self.client()
        client.context["Token"] = "fixture-token"
        client.close()
        self.assertFalse(client.context)
        client.http.close.assert_called_once()

    def questionnaire(self):
        return {
            "Id": 4, "Version": 5,
            "Items": [
                {"Id": 11, "SortNumber": 1, "SubjectType": 4, "Props": {"Items": {"Options": [
                    {"Id": 1, "SortNumber": 1}]}}},
                {"Id": 10, "SortNumber": 0, "SubjectType": 1, "Props": {"Items": {"Options": [
                    {"Id": 1, "SortNumber": 1}, {"Id": 5, "SortNumber": 5},
                    {"Id": 9, "SortNumber": 9, "IsHide": True}]}}},
            ],
        }

    def test_best_subjects_picks_highest_visible_option_and_comment(self):
        subjects = best_subjects(self.questionnaire())
        self.assertEqual(subjects, [
            {"SubjectId": 10, "SubjectItems": [{"OptionId": 5}]},
            {"SubjectId": 11, "SubjectItems": [{"OptionId": 1, "ItemValue": BEST_EVALUATION_COMMENT}]},
        ])

    def test_best_subjects_never_silently_skips_unknown_types(self):
        questionnaire = {"Items": [{"Id": 1, "SortNumber": 0, "SubjectType": 2, "Props": {"Items": {"Options": [
            {"Id": 1, "SortNumber": 1}]}}}]}
        with self.assertRaises(ProtocolError):
            best_subjects(questionnaire)

    def test_rsa_auth_key_text_interoperates_with_standard_rsa(self):
        result = rsa_encrypt_text("218064&TEST_USER", self.key_info)
        blocks = [bytes.fromhex(part).rjust(self.key.size_in_bytes(), b"\0") for part in result.split()]
        plain = b"".join(PKCS1_v1_5.new(self.key).decrypt(block, b"invalid") for block in blocks)
        self.assertEqual(plain.decode(), "218064&TEST_USER")

    def test_final_header_and_questionnaire_parameters(self):
        client = self.client()
        client.context = {"Code": "TEST_USER"}
        responses = {
            "FinalTaskAndQuestionnaire/GetFinalQuestionnaireHeaderAsync": {"CourseList": [{"TeacherList": []}]},
            "FinalTaskAndQuestionnaire/GetFinalQuestionnaireAsync": self.questionnaire(),
        }
        client.call = Mock(side_effect=lambda api, *args, **kwargs: responses[api])
        task = {"TaskId": "3", "Semester": "2026-2027-1"}
        course = {"QuestionnaireId": 4, "CourseCode": "43B103082"}
        client.final_header(task, course)
        self.assertEqual(client.call.call_args_list[0].args, (
            "FinalTaskAndQuestionnaire/GetFinalQuestionnaireHeaderAsync",
            {"PersonCode": "TEST_USER", "QuestionnaireId": 4, "QId": 4,
             "TaskId": "3", "QuestionnaireType": "Final", "CourseCode": "43B103082"},
            "questionnaire"))
        self.assertEqual(client.call.call_args_list[0].kwargs, {"semester": "2026-2027-1"})
        client.final_header(task, course)
        client.final_questionnaire(task, 4)
        self.assertEqual(client.call.call_args_list[2].args, (
            "FinalTaskAndQuestionnaire/GetFinalQuestionnaireAsync",
            {"QuestionnaireType": "Final", "Id": 4}, "questionnaire"))
        self.assertEqual(client.call.call_args_list[2].kwargs, {"semester": "2026-2027-1"})
        client.final_questionnaire(task, 4)
        # questionnaire cached after first load; header is always re-read for fresh AnswerStatus
        self.assertEqual(client.call.call_count, 3)

    def test_evaluate_course_submits_for_every_unanswered_teacher(self):
        client = self.client()
        client.context = {"Code": "TEST_USER"}
        client._key_info = self.key_info
        header = {"CourseList": [{"TeacherList": [
            {"TeacherName": "甲老师", "DetailId": 11, "AnswerStatus": 0},
            {"TeacherName": "乙老师", "DetailId": 12, "AnswerStatus": 2},
            {"TeacherName": "丙老师", "DetailId": 13, "AnswerStatus": 0},
        ]}]}
        calls = []

        def call(api, params=None, service="apiservice", page_context=None, semester=None):
            calls.append((api, params, service, semester))
            if api.endswith("GetFinalQuestionnaireHeaderAsync"):
                return header
            if api.endswith("GetFinalQuestionnaireAsync"):
                return self.questionnaire()
            if api == "Mycos.JP.Questionnaire.SaveAnswer":
                return True
            raise AssertionError(api)

        client.call = call
        task = {"TaskId": "3", "Semester": "2026-2027-1"}
        course = {"QuestionnaireId": 4, "CourseCode": "43B103082", "CourseName": "Java程序设计"}
        result = client.evaluate_course(task, course)
        self.assertEqual([item["detail_id"] for item in result["submitted"]], [11, 13])
        self.assertEqual([item["detail_id"] for item in result["skipped"]], [12])
        saves = [c for c in calls if c[0] == "Mycos.JP.Questionnaire.SaveAnswer"]
        self.assertEqual(len(saves), 2)
        params = saves[0][1]
        self.assertEqual(params["TaskId"], 3)
        self.assertEqual(params["QuestionnaireType"], "Final")
        self.assertEqual(params["Version"], "5")
        self.assertEqual(params["DetailId"], 11)
        self.assertEqual(params["IsChange"], 0)
        self.assertEqual(params["Subjects"][0], {"SubjectId": 10, "SubjectItems": [{"OptionId": 5}]})
        blocks = [bytes.fromhex(part).rjust(self.key.size_in_bytes(), b"\0") for part in params["AuthKey"].split()]
        plain = b"".join(PKCS1_v1_5.new(self.key).decrypt(block, b"invalid") for block in blocks)
        self.assertEqual(plain.decode(), "11&TEST_USER")
        self.assertEqual(saves[1][1]["DetailId"], 13)

    def test_evaluate_course_dry_run_does_not_submit(self):
        client = self.client()
        client.context = {"Code": "TEST_USER"}
        client._key_info = self.key_info
        client.call = Mock(side_effect=[
            {"CourseList": [{"TeacherList": [{"TeacherName": "甲老师", "DetailId": 11, "AnswerStatus": 0}]}]},
            self.questionnaire(),
        ])
        result = client.evaluate_course({"TaskId": "3", "Semester": "TERM"},
                                        {"QuestionnaireId": 4, "CourseCode": "X"}, dry_run=True)
        self.assertEqual([item["detail_id"] for item in result["submitted"]], [11])
        self.assertEqual(client.call.call_count, 2)

    def test_evaluate_course_requires_teacher_targets(self):
        client = self.client()
        client.context = {"Code": "TEST_USER"}
        client.call = Mock(return_value={"CourseList": [{"TeacherList": []}]})
        with self.assertRaises(ProtocolError):
            client.evaluate_course({"TaskId": "3", "Semester": "TERM"},
                                   {"QuestionnaireId": 4, "CourseCode": "X"})


if __name__ == "__main__":
    unittest.main()
