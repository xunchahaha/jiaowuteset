import base64
import json
import unittest
from unittest.mock import Mock

from Crypto.Cipher import AES, PKCS1_v1_5
from Crypto.PublicKey import RSA
from Crypto.Util.Padding import unpad

from scripts.mycos_protocol import (
    MycosClient, ORIGIN, PASSWORD_SEPARATOR, ProtocolError, WIRE_KEY, WIRE_SUFFIX,
    encode_request, encrypt_password,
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


if __name__ == "__main__":
    unittest.main()
