from flask import render_template, url_for, redirect, flash
from flask_login import login_required, current_user
from . import main

#main home landing page
@main.route('/')
def index():
    return render_template('index.html')

#dashboard route after login
@main.route('/dashboard')
@login_required
def dashboard():
    return render_template('dashboard.html')