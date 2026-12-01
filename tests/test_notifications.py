# Helper function
def login_and_get_token(client, email_address: str, password: str) -> str:
    payload = {
        "email_address": email_address,
        "password": password,
    }
    response = client.post("/api/auth/login", json=payload)
    assert response.status_code == 200, f"Login failed: {response.json()}"
    return response.json()["access_token"]


# ==============================================================================
# Test Cases for Notification Triggers
# ==============================================================================
class TestNotificationTriggers:
    def test_status_update_triggers_notification(self, client, candidate_application):
        recruiter = candidate_application["recruiter"]
        applicant = candidate_application["applicant"]
        app_id = candidate_application["application_id"]

        recruiter_token = login_and_get_token(client, recruiter["email_address"], recruiter["password"])
        applicant_token = login_and_get_token(client, applicant["email_address"], applicant["password"])

        recruiter_headers = {"Authorization": f"Bearer {recruiter_token}"}
        applicant_headers = {"Authorization": f"Bearer {applicant_token}"}

        # Recruiter updates status to Under Review
        update_res = client.patch(
            f"/api/applications/{app_id}/status",
            json={"status": "Under Review"},
            headers=recruiter_headers,
        )
        assert update_res.status_code == 200

        # Applicant receives notification
        notifs_res = client.get("/api/notifications", headers=applicant_headers)
        assert notifs_res.status_code == 200
        
        data = notifs_res.json()
        assert data["total_count"] == 1
        assert data["unread_count"] == 1
        assert data["notifications"][0]["notification_type"] == "status_update"
        assert "Under Review" in data["notifications"][0]["message"]
        assert recruiter["email_address"] not in data["notifications"][0]["message"]
        assert data["notifications"][0]["reference_id"] == app_id

    def test_interview_invitation_notification(self, client, candidate_application):
        recruiter = candidate_application["recruiter"]
        applicant = candidate_application["applicant"]
        app_id = candidate_application["application_id"]

        recruiter_token = login_and_get_token(client, recruiter["email_address"], recruiter["password"])
        applicant_token = login_and_get_token(client, applicant["email_address"], applicant["password"])

        recruiter_headers = {"Authorization": f"Bearer {recruiter_token}"}
        applicant_headers = {"Authorization": f"Bearer {applicant_token}"}

        profile = client.put(
            "/api/profiles/me",
            json={"first_name": "Alex", "last_name": "Rivera"},
            headers=recruiter_headers,
        )
        assert profile.status_code == 200

        # Recruiter invites to Interview
        interview_res = client.patch(
            f"/api/applications/{app_id}/status",
            json={"status": "Interview"},
            headers=recruiter_headers,
        )
        assert interview_res.status_code == 200

        # Verify applicant received INTERVIEW_INVITATION notification
        notifs_res = client.get("/api/notifications", headers=applicant_headers)
        assert notifs_res.status_code == 200
        data = notifs_res.json()
        assert data["total_count"] == 1
        assert data["notifications"][0]["notification_type"] == "interview_invitation"
        assert "Interview Invitation" in data["notifications"][0]["title"]
        assert "by Alex Rivera" in data["notifications"][0]["message"]
        assert recruiter["email_address"] not in data["notifications"][0]["message"]

    def test_apply_job_triggers_recruiter_notification(
        self, client, recruiter_user, second_user, recruiter_job, login_headers
    ):
        recruiter_headers = login_headers(recruiter_user)
        applicant_headers = login_headers(second_user)
        apply_url = f"/api/jobs/{recruiter_job['id']}/apply"

        # Upload a resume for applicant
        dummy_pdf = b"%PDF-1.4 test resume"
        upload_res = client.post(
            "/api/profiles/me/resumes",
            files={"file": ("my_resume.pdf", dummy_pdf, "application/pdf")},
            headers=applicant_headers,
        )
        assert upload_res.status_code == 201
        resume_id = upload_res.json()["id"]

        # Retrying the submission must not enqueue another notification.
        payload = {"resume_id": resume_id}
        apply_res = client.post(apply_url, json=payload, headers=applicant_headers)
        assert apply_res.status_code == 201
        assert client.post(apply_url, json=payload, headers=applicant_headers).status_code == 409

        # Check recruiter's notifications
        recruiter_notifs = client.get("/api/notifications", headers=recruiter_headers)
        assert recruiter_notifs.status_code == 200
        data = recruiter_notifs.json()
        assert data["total_count"] == 1
        assert data["unread_count"] == 1
        notif = data["notifications"][0]
        assert notif["notification_type"] == "application_received"
        assert notif["reference_type"] == "application"
        assert notif["reference_id"] == apply_res.json()["id"]
        assert recruiter_job["title"] in notif["title"]
        assert "new candidate" in notif["message"]
        detail = client.get(f"/api/applications/{notif['reference_id']}", headers=recruiter_headers)
        assert detail.status_code == 200
        assert detail.json()["job_id"] == recruiter_job["id"]

    def test_repeating_same_status_does_not_send_another_notification(
        self, client, candidate_application, login_headers
    ):
        recruiter_headers = login_headers(candidate_application["recruiter"])
        applicant_headers = login_headers(candidate_application["applicant"])
        app_id = candidate_application["application_id"]
        for _ in range(2):
            updated = client.patch(
                f"/api/applications/{app_id}/status",
                json={"status": "Under Review"},
                headers=recruiter_headers,
            )
            assert updated.status_code == 200

        notification_list = client.get("/api/notifications", headers=applicant_headers)
        assert notification_list.status_code == 200
        data = notification_list.json()
        assert data["total_count"] == data["unread_count"] == 1
        assert data["notifications"][0]["reference_type"] == "application"
        assert data["notifications"][0]["reference_id"] == app_id

# ==============================================================================
# Test Cases for Notification Management
# ==============================================================================
class TestNotificationManagement:
    def test_get_notifications_empty(self, client, test_user):
        token = login_and_get_token(client, test_user["email_address"], test_user["password"])
        response = client.get("/api/notifications", headers={"Authorization": f"Bearer {token}"})

        assert response.status_code == 200
        data = response.json()
        assert data["total_count"] == 0
        assert data["unread_count"] == 0
        assert data["notifications"] == []

    def test_get_notifications_unauthorized(self, client):
        response = client.get("/api/notifications")
        assert response.status_code == 401

    def test_mark_as_read_and_filter_unread(self, client, candidate_application):
        recruiter = candidate_application["recruiter"]
        applicant = candidate_application["applicant"]
        app_id = candidate_application["application_id"]

        recruiter_token = login_and_get_token(client, recruiter["email_address"], recruiter["password"])
        applicant_token = login_and_get_token(client, applicant["email_address"], applicant["password"])

        recruiter_headers = {"Authorization": f"Bearer {recruiter_token}"}
        applicant_headers = {"Authorization": f"Bearer {applicant_token}"}

        # Trigger 2 notifications
        client.patch(f"/api/applications/{app_id}/status", json={"status": "Under Review"}, headers=recruiter_headers)
        client.patch(f"/api/applications/{app_id}/status", json={"status": "Interview"}, headers=recruiter_headers)

        notifs_res = client.get("/api/notifications", headers=applicant_headers)
        notifications = notifs_res.json()["notifications"]
        assert len(notifications) == 2
        first_notif_id = notifications[0]["id"]

        # Mark first notification as read
        read_res = client.patch(f"/api/notifications/{first_notif_id}/read", headers=applicant_headers)
        assert read_res.status_code == 200
        assert read_res.json()["is_read"] is True

        # Query only unread
        unread_res = client.get("/api/notifications", params={"unread_only": True}, headers=applicant_headers)
        assert unread_res.status_code == 200
        unread_data = unread_res.json()
        assert unread_data["total_count"] == 2
        assert unread_data["unread_count"] == 1
        assert len(unread_data["notifications"]) == 1

    def test_mark_all_as_read(self, client, candidate_application):
        recruiter = candidate_application["recruiter"]
        applicant = candidate_application["applicant"]
        app_id = candidate_application["application_id"]

        recruiter_token = login_and_get_token(client, recruiter["email_address"], recruiter["password"])
        applicant_token = login_and_get_token(client, applicant["email_address"], applicant["password"])

        recruiter_headers = {"Authorization": f"Bearer {recruiter_token}"}
        applicant_headers = {"Authorization": f"Bearer {applicant_token}"}

        # Trigger notification
        client.patch(f"/api/applications/{app_id}/status", json={"status": "Under Review"}, headers=recruiter_headers)

        # Mark all as read
        read_all_res = client.patch("/api/notifications/read-all", headers=applicant_headers)
        assert read_all_res.status_code == 200

        notifs_res = client.get("/api/notifications", headers=applicant_headers)
        assert notifs_res.json()["unread_count"] == 0

    def test_delete_notification(self, client, candidate_application):
        recruiter = candidate_application["recruiter"]
        applicant = candidate_application["applicant"]
        app_id = candidate_application["application_id"]

        recruiter_token = login_and_get_token(client, recruiter["email_address"], recruiter["password"])
        applicant_token = login_and_get_token(client, applicant["email_address"], applicant["password"])

        recruiter_headers = {"Authorization": f"Bearer {recruiter_token}"}
        applicant_headers = {"Authorization": f"Bearer {applicant_token}"}

        # Trigger notification
        client.patch(f"/api/applications/{app_id}/status", json={"status": "Offered"}, headers=recruiter_headers)

        notifs = client.get("/api/notifications", headers=applicant_headers).json()["notifications"]
        notif_id = notifs[0]["id"]

        # Other users cannot see it in their inbox or change it via its ID.
        assert client.get("/api/notifications", headers=recruiter_headers).json()["total_count"] == 0
        assert client.patch(
            f"/api/notifications/{notif_id}/read", headers=recruiter_headers
        ).status_code == 403
        assert client.delete(f"/api/notifications/{notif_id}", headers=recruiter_headers).status_code == 403
        assert client.get("/api/notifications", headers=applicant_headers).json()["unread_count"] == 1

        # Owner deletes notification
        delete_res = client.delete(f"/api/notifications/{notif_id}", headers=applicant_headers)
        assert delete_res.status_code == 200

        # Verify it was removed
        remaining = client.get("/api/notifications", headers=applicant_headers).json()["notifications"]
        assert len(remaining) == 0

    def test_status_notification_names_updating_recruiter(self, client, candidate_application, login_headers):
        recruiter_headers = login_headers(candidate_application["recruiter"])
        applicant_headers = login_headers(candidate_application["applicant"])
        app_id = candidate_application["application_id"]

        client.put(
            "/api/profiles/me",
            json={"first_name": "Jordan", "last_name": "Lee"},
            headers=recruiter_headers,
        )

        res = client.patch(
            f"/api/applications/{app_id}/status",
            json={"status": "Interview"},
            headers=recruiter_headers,
        )
        assert res.status_code == 200

        notifs = client.get("/api/notifications", headers=applicant_headers).json()["notifications"]
        assert len(notifs) == 1
        assert "by Jordan Lee" in notifs[0]["message"]
