# ------------------------------ Helper Functions ------------------------------
# Maybe logging in each time isn't the best
# Also, those should ideally be fixtures (this is just to test the tests ;D)
def login_and_get_token(client, email_address: str, password: str) -> str:
    payload = {
        "email_address": email_address,
        "password": password
    }

    response = client.post("/api/auth/login", json=payload)

    # Verify correct login and extract token
    assert response.status_code == 200, f"Login failed: {response.json()}"
    return response.json()["access_token"]

# ==============================================================================
# Test Cases for the profile endpoint
# ==============================================================================
class TestProfile:
    def test_get_success(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Use the access token to get the profile
        profile_response = client.get("/api/profiles/me", headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert profile_response.status_code == 200
        assert "id" in profile_response.json()
        assert "first_name" in profile_response.json()
        assert "last_name" in profile_response.json()

        # Verify the profile data
        profile_data = profile_response.json()
        assert profile_data["first_name"] == ""
        assert profile_data["last_name"] == ""
        assert profile_data["links"] == []
        assert profile_data["languages"] == []
        assert profile_data["education"] == []
        assert profile_data["experience"] == []

    def test_set_success(self, test_user, client):
        # Log in to get the token
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Use the access token to update the profile
        update_payload = {
            "first_name": "John",
            "last_name": "Doe"
        }

        update_response = client.put("/api/profiles/me", json=update_payload, headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert update_response.status_code == 200
        
        # Verify the updated profile data
        updated_profile = update_response.json()
        assert updated_profile["first_name"] == "John"
        assert updated_profile["last_name"] == "Doe"

    def test_links_add_duplicate_and_delete(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])
        headers = {"Authorization": f"Bearer {access_token}"}

        res = client.post("/api/profiles/me/links", json={"link_type": "github", "url": "https://github.com/jdoe"}, headers=headers)
        assert res.status_code == 201
        link_id = res.json()["id"]

        dup = client.post("/api/profiles/me/links", json={"link_type": "github", "url": "https://github.com/other"}, headers=headers)
        assert dup.status_code == 409

        delete_res = client.delete(f"/api/profiles/me/links/{link_id}", headers=headers)
        assert delete_res.status_code == 204

    def test_languages_education_experience(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])
        headers = {"Authorization": f"Bearer {access_token}"}

        lang_res = client.post("/api/profiles/me/languages", json={"language": "French", "fluency_level": "Native"}, headers=headers)
        assert lang_res.status_code == 201

        edu_res = client.post("/api/profiles/me/education", json={"institution": "McGill", "degree": "B.Eng"}, headers=headers)
        assert edu_res.status_code == 201

        exp_res = client.post("/api/profiles/me/experience", json={"company_name": "Acme", "job_title": "Developer", "description": "Built **APIs**"}, headers=headers)
        assert exp_res.status_code == 201

        profile = client.get("/api/profiles/me", headers=headers).json()
        assert len(profile["languages"]) == 1
        assert len(profile["education"]) == 1
        assert len(profile["experience"]) == 1

        assert client.delete(f"/api/profiles/me/languages/{lang_res.json()['id']}", headers=headers).status_code == 204
        assert client.delete(f"/api/profiles/me/education/{edu_res.json()['id']}", headers=headers).status_code == 204
        assert client.delete(f"/api/profiles/me/experience/{exp_res.json()['id']}", headers=headers).status_code == 204

# ==============================================================================
# Test Cases for the resumes endpoint
# ==============================================================================
class TestResumes:
    def test_get_all(self, test_user, client, add_resumes_for_user):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Use the token to get all resumes
        resumes_response = client.get("/api/profiles/me/resumes", headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert resumes_response.status_code == 200
        assert isinstance(resumes_response.json(), list)
        assert len(resumes_response.json()) == 3  

    def test_get_specific_success(self, test_user, client, add_resumes_for_user):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        resume = add_resumes_for_user[0]  # Get the first resume added for the user
        specific_resume_response = client.get(f"/api/profiles/me/resumes/{resume.id}", headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response --> There is no response, it download the file
        assert specific_resume_response.status_code == 200
        assert specific_resume_response.headers["content-type"] == "application/pdf"
        assert specific_resume_response.content.startswith(b"%PDF")  # Check if the content starts with PDF header

    def test_get_specific_not_found(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Use the token and get a non-existent resume (e.g., ID 999)
        non_existent_resume_id = 999
        specific_resume_response = client.get(f"/api/profiles/me/resumes/{non_existent_resume_id}", headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert specific_resume_response.status_code == 404

# -------------------------------- Upload Tests --------------------------------
    def test_upload_success(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Create a dummy PDF
        dummy_pdf = b"%PDF-1.4\n%Dummy PDF content"

        files = {"file": ("dummy_resume.pdf", dummy_pdf, "application/pdf")}
        upload_response = client.post("/api/profiles/me/resumes", files=files, headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert upload_response.status_code == 201

    def test_upload_non_pdf(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])
        
        # Create a dummy text file
        dummy_text = b"Dummy text content"
        
        files = {"file": ("dummy_resume.txt", dummy_text, "text/plain")}
        upload_response = client.post("/api/profiles/me/resumes", files=files, headers={"Authorization": f"Bearer {access_token}"})
        
        # Verify the response
        assert upload_response.status_code == 400

    def test_upload_oversize(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])
        
        # Create a dummy PDF larger than 5MB
        oversize_pdf = b"%PDF-1.4\n" + b"A" * (5 * 1024 * 1024 + 1)  # Just over 5MB
        
        files = {"file": ("oversize_resume.pdf", oversize_pdf, "application/pdf")}
        upload_response = client.post("/api/profiles/me/resumes", files=files, headers={"Authorization": f"Bearer {access_token}"})
        
        # Verify the response
        assert upload_response.status_code == 413

    def test_upload_too_many(self, test_user, client, add_resumes_for_user):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Create a dummy PDF
        for i in range(3):
            dummy_pdf = b"%PDF-1.4\n%Dummy PDF content"
            files = {"file": ("dummy_resume.pdf", dummy_pdf, "application/pdf")}
            upload_response = client.post("/api/profiles/me/resumes", files=files, headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert upload_response.status_code == 403

# ------------------------------------------------------------------------------

    def test_set_default_success(self, test_user, client, add_resumes_for_user):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Set resume n°2 as default
        resume_to_set_default = add_resumes_for_user[1]
        set_default_response = client.patch(f"/api/profiles/me/resumes/{resume_to_set_default.id}/default", headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert set_default_response.status_code == 200
        assert set_default_response.json()["is_default"] is True

        # Verify it stays default and the previous gets reset
        resumes_response = client.get("/api/profiles/me/resumes", headers={"Authorization": f"Bearer {access_token}"})
        resumes_by_id = {resume["id"]: resume for resume in resumes_response.json()}
        assert resumes_by_id[resume_to_set_default.id]["is_default"] is True
        assert resumes_by_id[add_resumes_for_user[0].id]["is_default"] is False

    def test_set_default_failure(self, test_user, client, add_resumes_for_user):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Try to set a non-existent resume as default
        set_default_response = client.patch("/api/profiles/me/resumes/999/default", headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert set_default_response.status_code == 404

    def test_cannot_access_others_resume(self, test_user, second_user, client, add_resumes_for_user):
        access_token = login_and_get_token(client, second_user["email_address"], second_user["password"])
        resume = add_resumes_for_user[0]

        response = client.get(
            f"/api/profiles/me/resumes/{resume.id}",
            headers={"Authorization": f"Bearer {access_token}"},
        )

        assert response.status_code == 404

    def test_delete_success(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Create a dummy PDF
        dummy_pdf = b"%PDF-1.4\n%Dummy PDF content"
        files = {"file": ("dummy_resume.pdf", dummy_pdf, "application/pdf")}
        upload_response = client.post("/api/profiles/me/resumes", files=files, headers={"Authorization": f"Bearer {access_token}"})

        # Verify the upload
        assert upload_response.status_code == 201
        uploaded_resume_id = upload_response.json()["id"]

        # Delete the uploaded resume
        delete_response = client.delete(f"/api/profiles/me/resumes/{uploaded_resume_id}", headers={"Authorization": f"Bearer {access_token}"})

        # Verify the delete
        assert delete_response.status_code == 204

    def test_delete_failure(self, test_user, client):
        access_token = login_and_get_token(client, test_user["email_address"], test_user["password"])

        # Try to delete a non-existent resume
        delete_response = client.delete("/api/profiles/me/resumes/999", headers={"Authorization": f"Bearer {access_token}"})

        # Verify the response
        assert delete_response.status_code == 404


class TestRecruiterProfile:
    def test_recruiter_updates_and_exposes_public_profile(
        self, client, recruiter_user, test_user, login_headers
    ):
        recruiter_headers = login_headers(recruiter_user)
        candidate_headers = login_headers(test_user)

        update_res = client.put(
            "/api/profiles/me",
            json={
                "first_name": "Claire",
                "last_name": "Martin",
                "company_name": "Northstar Labs",
                "job_title": "Lead Technical Recruiter",
                "location": "Montreal, QC",
                "bio": "Hiring **backend** and platform engineers.",
            },
            headers=recruiter_headers,
        )
        assert update_res.status_code == 200
        body = update_res.json()
        assert body["company_name"] == "Northstar Labs"
        assert body["job_title"] == "Lead Technical Recruiter"
        assert body["location"] == "Montreal, QC"
        assert body["bio"] == "Hiring **backend** and platform engineers."

        link_res = client.post(
            "/api/profiles/me/links",
            json={"link_type": "linkedin", "url": "https://linkedin.com/in/cmartin"},
            headers=recruiter_headers,
        )
        assert link_res.status_code == 201

        public_res = client.get(
            f"/api/profiles/recruiters/{recruiter_user['id']}",
            headers=candidate_headers,
        )
        assert public_res.status_code == 200
        public_data = public_res.json()
        assert public_data["user_id"] == recruiter_user["id"]
        assert public_data["first_name"] == "Claire"
        assert public_data["last_name"] == "Martin"
        assert public_data["company_name"] == "Northstar Labs"
        assert public_data["job_title"] == "Lead Technical Recruiter"
        assert public_data["location"] == "Montreal, QC"
        assert public_data["links"][0]["url"] == "https://linkedin.com/in/cmartin"

    def test_public_recruiter_profile_rejects_non_recruiter_and_missing(
        self, client, test_user, second_user, login_headers
    ):
        headers = login_headers(second_user)
        assert client.get(f"/api/profiles/recruiters/{test_user['id']}", headers=headers).status_code == 404
        assert client.get("/api/profiles/recruiters/999999", headers=headers).status_code == 404
        assert client.get(f"/api/profiles/recruiters/{test_user['id']}").status_code == 401
