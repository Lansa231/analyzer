package lk.wellala.portal

import android.content.Context
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

private const val SITE = "https://wellbiopaper.lk"
private const val KEY = "AIzaSyDMg2pV6BZZi0dFCfteM1BSx_0Ac3P43s8" // public Firebase web key

/** Same Firebase accounts and same /api permission rules as the website. Call off the main thread. */
class Repository(context: Context) {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val http = OkHttpClient()
    private var token: String? = null
    val signedIn get() = prefs.contains("refresh")

    private fun post(url: String, body: JSONObject, auth: Boolean = false): JSONObject {
        val request = Request.Builder().url(url).header("Referer", "$SITE/")
            .post(body.toString().toRequestBody("application/json".toMediaType()))
        if (auth) token?.let { request.header("Authorization", "Bearer $it") }
        http.newCall(request.build()).execute().use { r ->
            val json = JSONObject(r.body!!.string())
            if (!r.isSuccessful) {
                val e = json.opt("error")
                error(if (e is JSONObject) e.optString("message") else e?.toString() ?: "Request failed")
            }
            return json
        }
    }
    private fun api(vararg pairs: Pair<String, Any>) = post("$SITE/api", JSONObject(mapOf(*pairs)), true)
    private fun firebase(method: String, body: JSONObject) =
        post("https://identitytoolkit.googleapis.com/v1/accounts:$method?key=$KEY", body)

    fun login(id: String, password: String) {
        val email = if ("@" in id) id else api("op" to "loginemail", "ident" to id.uppercase(), "password" to password)
            .optString("email").ifEmpty { error("Wrong NIC/barcode or password") }
        val a = firebase("signInWithPassword", JSONObject().put("email", email).put("password", password).put("returnSecureToken", true))
        prefs.edit().putString("refresh", a.getString("refreshToken")).apply()
    }
    fun resetPassword(email: String) { firebase("sendOobCode", JSONObject().put("requestType", "PASSWORD_RESET").put("email", email)) }
    fun logout() { prefs.edit().clear().apply(); token = null }

    fun load(): Data {
        val a = post("https://securetoken.googleapis.com/v1/token?key=$KEY",
            JSONObject().put("grant_type", "refresh_token").put("refresh_token", prefs.getString("refresh", "")))
        token = a.getString("id_token")
        val uid = a.getString("user_id")
        var role = ""
        var me = JSONObject()
        for (col in listOf("admins", "teachers", "examiners", "students")) {
            val d = runCatching { api("op" to "get", "col" to col, "id" to uid).optJSONObject("data") }.getOrNull()
            if (d != null) { role = col; me = d; break }
        }
        check(role.isNotEmpty()) { "No profile found for this account" }
        check(role == "admins" || role == "students" || me.optBoolean("verified")) { "Waiting for developer approval" }

        val papers = list("papers", null).sortedByDescending { it.optString("date") }
        var results = emptyList<Result>()
        var students = emptyList<JSONObject>()
        if (role == "students") {
            val marks = api("op" to "mymarks").optJSONObject("marks") ?: JSONObject()
            results = papers.mapNotNull { p ->
                val v = marks.opt(p.getString("id"))
                val mark = ((v as? JSONObject)?.opt("mark") ?: v) as? Number
                mark?.let { Result(p.optString("title"), p.optString("date"), it.toDouble(), p.optDouble("max", 100.0)) }
            }
        } else students = list("students", if (role == "admins") null else me.optString("center"))
        return Data(role, me, results, students)
    }
    private fun list(col: String, center: String?): List<JSONObject> {
        val where = JSONArray()
        if (center != null) where.put(JSONObject().put("f", "center").put("op", "==").put("v", center))
        val docs = api("op" to "list", "col" to col, "where" to where).getJSONArray("docs")
        return List(docs.length()) { docs.getJSONObject(it).let { d -> d.getJSONObject("data").put("id", d.getString("id")) } }
    }
}

data class Result(val title: String, val date: String, val mark: Double, val max: Double) {
    val percent get() = if (max > 0) (mark / max).toFloat().coerceIn(0f, 1f) else 0f
}
data class Data(val role: String, val me: JSONObject, val results: List<Result>, val students: List<JSONObject>)
